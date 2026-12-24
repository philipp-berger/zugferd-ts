/**
 * Robustness regression suite for the PDF/A-3b validator (verapdf-lite).
 *
 * The module runs on UNTRUSTED input PDFs; its contract is that
 * `validatePdfA(bytes)` ALWAYS resolves to `{ valid, issues }` and NEVER
 * throws/rejects, regardless of how malformed the input is. These tests pin
 * the five robustness fixes:
 *
 *   FIX 1 — corrupt FlateDecode /Metadata stream → invalid result, no throw.
 *   FIX 2 — a foreign-namespace `xxx:part` must not pollute the pdfaid part.
 *   FIX 3 — a bare pdfaid URI (no bound prefix) must not suppress the
 *           "missing identification" failure.
 *   FIX 4 — a /Kids-split EmbeddedFiles name tree still finds the attachment.
 *   FIX 5 — fx:DocumentFileName matches the embedded-name SET (AFRelationship
 *           Alternative/Source preferred), not index 0.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFDocument,
  PDFName,
  PDFArray,
  PDFDict,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib';
import { embedXml } from '../../src/pdf/embedder.js';
import { validatePdfA } from '../../src/pdfa/index.js';
import { extractXmpFacts } from '../../src/pdfa/xmp-parser.js';
import { extractAllFacts } from '../../src/pdfa/extractor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CII_XML = fs.readFileSync(
  path.join(__dirname, '..', 'golden', 'en16931', 'invoice.xml'),
  'utf-8',
);

async function minimalPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  return doc.save();
}

async function zugferdPdf(): Promise<Uint8Array> {
  return embedXml(await minimalPdf(), CII_XML);
}

// ─── FIX 1: unguarded extract/evaluate over corrupt streams ──────────────────

describe('validatePdfA — FIX 1: corrupt stream never throws', () => {
  it('a corrupt FlateDecode /Metadata stream → valid:false, not a rejection', async () => {
    // Build a valid ZUGFeRD PDF, then replace the /Metadata stream with a raw
    // stream whose /Filter is FlateDecode but whose body is NOT valid zlib data,
    // so decodePDFRawStream(...).decode() throws Z_DATA_ERROR inside extraction.
    const doc = await PDFDocument.load(await zugferdPdf(), { updateMetadata: false });
    const garbage = Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    const corruptStream = doc.context.stream(garbage, {
      Type: 'Metadata',
      Subtype: 'XML',
      Filter: 'FlateDecode',
    });
    expect(corruptStream).toBeInstanceOf(PDFRawStream);
    const corruptRef = doc.context.register(corruptStream);
    doc.catalog.set(PDFName.of('Metadata'), corruptRef);

    const corrupt = await doc.save({ updateFieldAppearances: false });

    let result: Awaited<ReturnType<typeof validatePdfA>>;
    await expect(
      (async () => {
        result = await validatePdfA(corrupt);
      })(),
    ).resolves.toBeUndefined();

    expect(result!.valid).toBe(false);
    expect(Array.isArray(result!.issues)).toBe(true);
    expect(result!.issues.length).toBeGreaterThan(0);
    // The decode throw is caught by the extract/evaluate guard (FIX 1), which
    // emits the dedicated PDFA:extract-error issue rather than rejecting.
    expect(result!.issues.map((i) => i.ruleId)).toContain('PDFA:extract-error');
    for (const issue of result!.issues) {
      expect(typeof issue.ruleId).toBe('string');
      expect(['error', 'warning', 'notice']).toContain(issue.severity);
    }
  });

  it('truncated / garbage bytes resolve to an invalid result, never reject', async () => {
    const garbage = new TextEncoder().encode('%PDF-1.7\nnot really a pdf at all\n');
    const result = await validatePdfA(garbage);
    expect(result.valid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });
});

// ─── FIX 2: foreign-namespace local-name collision ───────────────────────────

describe('extractXmpFacts — FIX 2: namespace-aware collection', () => {
  it('a foreign-namespace xxx:part does not pollute the pdfaid part value', async () => {
    const xmp =
      '<?xpacket begin="﻿"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      // foreign "part" in an unrelated namespace, declared BEFORE pdfaid
      '<rdf:Description rdf:about="" xmlns:xxx="http://example.com/foreign/">' +
      '<xxx:part>99</xxx:part>' +
      '</rdf:Description>' +
      // the real pdfaid identification
      '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
      '<pdfaid:part>3</pdfaid:part>' +
      '<pdfaid:conformance>B</pdfaid:conformance>' +
      '</rdf:Description>' +
      '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>';

    const facts = await extractXmpFactsFromString(xmp);
    expect(facts.part).toBe(3);
    expect(facts.conformance).toBe('B');
  });
});

// ─── FIX 3: bare pdfaid URI must not assert identification ────────────────────

describe('extractXmpFacts — FIX 3: identification needs a bound prefix + value', () => {
  it('a bare pdfaid URI in a comment does not assert PDFAIdentification', async () => {
    const xmp =
      '<?xpacket begin="﻿"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<!-- mentions http://www.aiim.org/pdfa/ns/id/ but never binds it -->' +
      '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      '<dc:title>x</dc:title>' +
      '</rdf:Description>' +
      '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>';

    const facts = await extractXmpFactsFromString(xmp);
    expect(facts.containsPDFAIdentification).toBe(false);
    expect(facts.part).toBeNull();
    expect(facts.conformance).toBeNull();
  });

  it('a real bound pdfaid prefix with a value does assert identification', async () => {
    const xmp =
      '<?xpacket begin="﻿"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
      '<pdfaid:part>3</pdfaid:part>' +
      '<pdfaid:conformance>B</pdfaid:conformance>' +
      '</rdf:Description>' +
      '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>';

    const facts = await extractXmpFactsFromString(xmp);
    expect(facts.containsPDFAIdentification).toBe(true);
    expect(facts.part).toBe(3);
  });
});

// ─── FIX 4: /Kids-split EmbeddedFiles name tree ──────────────────────────────

describe('extractAllFacts — FIX 4: /Kids-split name tree', () => {
  it('finds the embedded file when the name tree is split into /Kids', async () => {
    const doc = await PDFDocument.load(await zugferdPdf(), { updateMetadata: false });

    // Relocate the EmbeddedFiles /Names leaf under an intermediate /Kids node.
    const namesDict = doc.context.lookup(
      doc.catalog.get(PDFName.of('Names')),
    ) as PDFDict;
    const efDict = doc.context.lookup(
      namesDict.get(PDFName.of('EmbeddedFiles')),
    ) as PDFDict;
    const leafNames = efDict.get(PDFName.of('Names')) as PDFArray;

    // New intermediate node holding the original /Names leaf array.
    const kidNode = doc.context.obj({});
    kidNode.set(PDFName.of('Names'), leafNames);
    const kidRef = doc.context.register(kidNode);

    const kidsArray = PDFArray.withContext(doc.context);
    kidsArray.push(kidRef);

    efDict.delete(PDFName.of('Names'));
    efDict.set(PDFName.of('Kids'), kidsArray);

    const split = await doc.save({ updateFieldAppearances: false });

    // Direct fact check: the attachment is discovered through the /Kids branch.
    const reloaded = await PDFDocument.load(split, { updateMetadata: false });
    const facts = extractAllFacts(reloaded);
    expect(facts.containsEmbeddedFile).toBe(true);
    expect(facts.attachmentFilenames).toContain('factur-x.xml');

    // And the public verdict must not raise a spurious "no embedded file".
    const result = await validatePdfA(split);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ZUGFeRD:embedded-file');
  });
});

// ─── FIX 5: fx:DocumentFileName matched against the name SET ──────────────────

describe('extractAllFacts — FIX 5: AFRelationship-aware attachment selection', () => {
  it('prefers the AFRelationship Alternative filespec, not index 0', async () => {
    const doc = await PDFDocument.load(await zugferdPdf(), { updateMetadata: false });

    // Prepend a SECOND, non-invoice attachment (no AFRelationship) at index 0 of
    // the EmbeddedFiles name array, so the invoice is no longer first.
    const namesDict = doc.context.lookup(
      doc.catalog.get(PDFName.of('Names')),
    ) as PDFDict;
    const efDict = doc.context.lookup(
      namesDict.get(PDFName.of('EmbeddedFiles')),
    ) as PDFDict;
    const nameArray = efDict.get(PDFName.of('Names')) as PDFArray;

    // Reuse the existing filespec ref as a stand-in payload for the extra entry;
    // give it a name that sorts before "factur-x.xml" and no AFRelationship.
    const existingSpecRef = nameArray.get(1) as PDFRef;
    const extraSpec = doc.context.obj({});
    extraSpec.set(PDFName.of('F'), PDFString.of('attachment.bin'));
    const extraSpecRef = doc.context.register(extraSpec);

    // Name-tree keys are PDF strings (decoded via decodeText), not name objects.
    const newNames = PDFArray.withContext(doc.context);
    newNames.push(PDFString.of('attachment.bin'));
    newNames.push(extraSpecRef);
    newNames.push(PDFString.of('factur-x.xml'));
    newNames.push(existingSpecRef);
    efDict.set(PDFName.of('Names'), newNames);

    const multi = await doc.save({ updateFieldAppearances: false });
    const reloaded = await PDFDocument.load(multi, { updateMetadata: false });
    const facts = extractAllFacts(reloaded);

    // The set carries both names; the preferred name is the AFRelationship one.
    expect(facts.attachmentFilenames).toContain('factur-x.xml');
    expect(facts.attachmentFilenames).toContain('attachment.bin');
    expect(facts.attachmentFilename).toBe('factur-x.xml');

    // The fx:DocumentFileName cross-check must NOT report a spurious mismatch.
    const result = await validatePdfA(multi);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ZUGFeRD:fx:DocumentFileName');
  });
});

// ─── helper: feed an arbitrary XMP string through extractXmpFacts ─────────────

/**
 * extractXmpFacts takes a PDFDocument; for unit-testing the XMP logic directly
 * we wrap an arbitrary XMP string in a real catalog /Metadata stream, save, and
 * reload so the parser sees it exactly as it would in a real PDF.
 */
async function extractXmpFactsFromString(
  xmp: string,
): Promise<ReturnType<typeof extractXmpFacts>> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const metaStream = doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' });
  const metaRef = doc.context.register(metaStream);
  doc.catalog.set(PDFName.of('Metadata'), metaRef);
  const bytes = await doc.save();
  const reloaded = await PDFDocument.load(bytes, { updateMetadata: false });
  return extractXmpFacts(reloaded);
}
