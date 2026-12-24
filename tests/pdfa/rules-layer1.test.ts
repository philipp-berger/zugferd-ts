/**
 * VALPDF-03: Layer-1 container rules fire correctly.
 *
 * Uses targeted PDF mutations + direct fact evaluation so each rule is exercised
 * in isolation (the engine's `evaluate(facts)` is pure over extracted facts).
 */

import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { validatePdfA, evaluate, extractAllFacts } from '../../src/pdfa/index.js';
import { extractXmpFacts } from '../../src/pdfa/xmp-parser.js';

async function plainPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  return doc.save();
}

describe('Layer-1 container rules (VALPDF-03)', () => {
  it('missing /Metadata → fails containsMetadata (ISO_19005_1:6.7.2:1)', async () => {
    const result = await validatePdfA(await plainPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.7.2:1');
  });

  it('pdfaid:part=1 → fails ISO_19005_3:6.6.4:2 (part must be 3)', async () => {
    // Build a doc with a custom XMP declaring part=1, then evaluate.
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const xmp =
      '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
      '<pdfaid:part>1</pdfaid:part>' +
      '<pdfaid:conformance>B</pdfaid:conformance>' +
      '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
    const ref = doc.context.register(
      doc.context.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' }),
    );
    doc.catalog.set(PDFName.of('Metadata'), ref);
    const facts = extractAllFacts(doc);

    expect(facts.xmp.part).toBe(1);
    const result = evaluate(facts);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_3:6.6.4:2');
    // conformance=B is still valid, so :3 should NOT fire
    expect(ids).not.toContain('ISO_19005_3:6.6.4:3');
  });

  it('missing /OutputIntents → fails ISO_19005_1:6.2.2:1', async () => {
    const result = await validatePdfA(await plainPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.2.2:1');
  });

  it('font with no embedded program → fails ISO_19005_1:6.3.4:1', async () => {
    // A StandardFont (Helvetica) has no FontFile in its descriptor.
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Invoice', { x: 50, y: 800, size: 12, font, color: rgb(0, 0, 0) });
    const bytes = await doc.save();

    const loaded = await PDFDocument.load(bytes, { updateMetadata: false });
    const facts = extractAllFacts(loaded);
    // there must be at least one font bag, and it must not contain a font file
    expect(facts.byType.PDFont.length).toBeGreaterThanOrEqual(1);
    const result = evaluate(facts);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.3.4:1');
  });

  it('no fonts at all → font rule is vacuously satisfied (does not fire)', async () => {
    const result = await validatePdfA(await plainPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ISO_19005_1:6.3.4:1');
  });

  it('no forbidden actions in a plain PDF → action rule does not fire', async () => {
    const result = await validatePdfA(await plainPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ISO_19005_1:6.6.1:1');
  });

  it('encrypted PDF → load failure reported as ISO_19005_1:6.1.3:2 (Pitfall 4)', async () => {
    const encrypted = new TextEncoder().encode(
      `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj
4 0 obj<</Filter/Standard/V 1/R 2/O(xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx)/U(xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx)/P -44>>endobj
trailer<</Root 1 0 R/Encrypt 4 0 R/Size 5>>
%%EOF`,
    );
    const result = await validatePdfA(encrypted);
    expect(result.valid).toBe(false);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.1.3:2');
  });

  it('xmp facts: pdfaid prefix is detected for prefix-check rules', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const xmp =
      '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
      '<pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>' +
      '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
    const ref = doc.context.register(
      doc.context.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' }),
    );
    doc.catalog.set(PDFName.of('Metadata'), ref);
    const facts = extractXmpFacts(doc);
    expect(facts.partPrefix).not.toBeNull();
    expect(facts.conformancePrefix).not.toBeNull();
  });
});
