/**
 * Tests for embedXml / extractXml (PDF/A-3b overlay).
 *
 * PDFs are created in-test via PDFDocument.create() — no external fixture file.
 */

import { describe, it, expect } from 'vitest';
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFRef,
} from 'pdf-lib';
import { embedXml } from '../../src/pdf/embedder.js';
import { extractXml } from '../../src/pdf/extract.js';
import { SRGB_ICC_BASE64 } from '../../src/pdf/icc-profile.js';
import { ZugferdProfile } from '../../src/model/invoice.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Create a minimal in-memory PDF (1 blank page). */
async function minimalPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]); // A4
  return doc.save();
}

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">
  <ID>TEST-001</ID>
</Invoice>`;

// ─── ICC profile ─────────────────────────────────────────────────────────────

describe('SRGB_ICC_BASE64', () => {
  it('decodes to ~3024 bytes', () => {
    const bytes = Buffer.from(SRGB_ICC_BASE64, 'base64');
    expect(bytes.length).toBe(3024);
  });
});

// ─── embedXml structural assertions ──────────────────────────────────────────

describe('embedXml — structural (PDF-01..05)', () => {
  it('returns a non-empty Uint8Array', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);
    expect(out).toBeInstanceOf(Uint8Array);
    expect(out.length).toBeGreaterThan(0);
  });

  it('attachment present with correct filename (default: factur-x.xml)', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const doc = await PDFDocument.load(out);
    const namesDict = doc.catalog.lookup(PDFName.of('Names'), PDFDict);
    const efDict = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
    const nameArr = efDict.lookup(PDFName.of('Names'), PDFArray);
    expect(nameArr.size()).toBeGreaterThanOrEqual(2);

    // First entry in the name pair is the filename (PDFHexString or PDFString)
    const nameObj = nameArr.lookup(0) as { decodeText: () => string };
    expect(nameObj.decodeText()).toBe('factur-x.xml');
  });

  it('catalog /AF array is present and non-empty', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const doc = await PDFDocument.load(out);
    const af = doc.catalog.lookup(PDFName.of('AF'), PDFArray);
    expect(af).toBeDefined();
    expect(af.size()).toBeGreaterThanOrEqual(1);
  });

  it('fileSpec has AFRelationship /Alternative', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const doc = await PDFDocument.load(out);
    const namesDict = doc.catalog.lookup(PDFName.of('Names'), PDFDict);
    const efDict = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
    const nameArr = efDict.lookup(PDFName.of('Names'), PDFArray);
    const fileSpec = nameArr.lookup(1, PDFDict);
    const afRel = fileSpec.get(PDFName.of('AFRelationship'));
    expect(afRel?.toString()).toBe('/Alternative');
  });

  it('/OutputIntents present with GTS_PDFA1', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const doc = await PDFDocument.load(out);
    const outputIntents = doc.catalog.lookup(PDFName.of('OutputIntents'), PDFArray);
    expect(outputIntents).toBeDefined();
    expect(outputIntents.size()).toBe(1);

    const intent = outputIntents.lookup(0, PDFDict);
    const s = intent.get(PDFName.of('S'));
    // context.obj converts string → PDFName, so it serialises as /GTS_PDFA1
    expect(s?.toString()).toBe('/GTS_PDFA1');
  });

  it('/MarkInfo present with Marked=true', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const doc = await PDFDocument.load(out);
    const markInfo = doc.catalog.lookup(PDFName.of('MarkInfo'), PDFDict);
    expect(markInfo).toBeDefined();
    const marked = markInfo.get(PDFName.of('Marked'));
    expect(marked?.toString()).toBe('true');
  });

  it('/StructTreeRoot present', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const doc = await PDFDocument.load(out);
    const structRoot = doc.catalog.get(PDFName.of('StructTreeRoot'));
    expect(structRoot).toBeDefined();
    // It is a PDFRef pointing to a dict
    expect(structRoot).toBeInstanceOf(PDFRef);
  });

  it('/Metadata stream contains pdfaid:part=3, conformance=B', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    // XMP is stored uncompressed — scan raw bytes as text
    const text = new TextDecoder('latin1').decode(out);
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(text).toContain('<pdfaid:conformance>B</pdfaid:conformance>');
  });

  it('XMP fx:DocumentFileName equals attachment filename', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    const text = new TextDecoder('latin1').decode(out);
    expect(text).toContain('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>');
  });

  it('no cross-reference object streams (useObjectStreams:false)', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);

    // Object streams start with "/Type /ObjStm" — must not appear in PDF/A
    const text = new TextDecoder('latin1').decode(out);
    expect(text).not.toContain('/ObjStm');
  });
});

// ─── Custom filename ──────────────────────────────────────────────────────────

describe('embedXml — filename option (PDF-02)', () => {
  it('uses ZUGFeRD-invoice.xml when specified', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML, { filename: 'ZUGFeRD-invoice.xml' });

    const doc = await PDFDocument.load(out);
    const namesDict = doc.catalog.lookup(PDFName.of('Names'), PDFDict);
    const efDict = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
    const nameArr = efDict.lookup(PDFName.of('Names'), PDFArray);
    const nameObj = nameArr.lookup(0) as { decodeText: () => string };
    expect(nameObj.decodeText()).toBe('ZUGFeRD-invoice.xml');
  });

  it('XMP fx:DocumentFileName matches custom filename', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML, { filename: 'ZUGFeRD-invoice.xml' });

    const text = new TextDecoder('latin1').decode(out);
    expect(text).toContain(
      '<fx:DocumentFileName>ZUGFeRD-invoice.xml</fx:DocumentFileName>',
    );
  });
});

// ─── Profile conformance level ────────────────────────────────────────────────

describe('embedXml — ZUGFeRD profile (PDF-03)', () => {
  it('EN16931 profile sets ConformanceLevel=EN 16931', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML, { profile: ZugferdProfile.EN16931 });
    const text = new TextDecoder('latin1').decode(out);
    expect(text).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>');
  });

  it('EXTENDED profile sets ConformanceLevel=EXTENDED', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML, { profile: ZugferdProfile.EXTENDED });
    const text = new TextDecoder('latin1').decode(out);
    expect(text).toContain('<fx:ConformanceLevel>EXTENDED</fx:ConformanceLevel>');
  });

  it('XRECHNUNG profile throws (XML-only, no PDF container)', async () => {
    const src = await minimalPdf();
    await expect(
      embedXml(src, SAMPLE_XML, { profile: ZugferdProfile.XRECHNUNG }),
    ).rejects.toThrow('XRECHNUNG');
  });
});

// ─── Round-trip ───────────────────────────────────────────────────────────────

describe('Round-trip embed → extract (PDF-06)', () => {
  it('returns original XML exactly (default filename)', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML);
    const recovered = await extractXml(out);
    expect(recovered).toBe(SAMPLE_XML);
  });

  it('returns original XML exactly (ZUGFeRD-invoice.xml)', async () => {
    const src = await minimalPdf();
    const out = await embedXml(src, SAMPLE_XML, { filename: 'ZUGFeRD-invoice.xml' });
    const recovered = await extractXml(out);
    expect(recovered).toBe(SAMPLE_XML);
  });

  it('round-trips Unicode XML content correctly', async () => {
    const unicodeXml = '<?xml version="1.0" encoding="UTF-8"?><n>Schäfer &amp; Söhne</n>';
    const src = await minimalPdf();
    const out = await embedXml(src, unicodeXml);
    const recovered = await extractXml(out);
    expect(recovered).toBe(unicodeXml);
  });
});

// ─── extractXml error handling ────────────────────────────────────────────────

describe('extractXml — error handling (PDF-06)', () => {
  it('throws if no embedded XML found', async () => {
    // A plain PDF with no attachments
    const doc = await PDFDocument.create();
    doc.addPage();
    const plain = await doc.save();
    await expect(extractXml(plain)).rejects.toThrow();
  });
});
