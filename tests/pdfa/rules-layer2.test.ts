/**
 * VALPDF-04: Layer-2 ZUGFeRD embedded-file rules fire correctly, including the
 * multi-instance case (two file specs, one missing AFRelationship → fail).
 */

import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, AFRelationship as PdfLibAFRelationship } from 'pdf-lib';
import { embedXml } from '../../src/pdf/embedder.js';
import { validatePdfA, evaluate, extractAllFacts } from '../../src/pdfa/index.js';

const SAMPLE_XML =
  '<?xml version="1.0" encoding="UTF-8"?><rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"><x>1</x></rsm:CrossIndustryInvoice>';

async function minimalPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  return doc.save();
}

describe('Layer-2 embedded-file rules (VALPDF-04)', () => {
  it('embedder output passes AFRelationship + associated-file + MIME', async () => {
    const out = await embedXml(await minimalPdf(), SAMPLE_XML);
    const result = await validatePdfA(out);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ISO_19005_3:6.8:1');
    expect(ids).not.toContain('ISO_19005_3:6.8:3');
    expect(ids).not.toContain('ISO_19005_3:6.8:4');
  });

  it('file spec missing /AFRelationship → fails ISO_19005_3:6.8:3', async () => {
    const out = await embedXml(await minimalPdf(), SAMPLE_XML);
    const doc = await PDFDocument.load(out, { updateMetadata: false });

    // Reach the single filespec and delete AFRelationship
    const namesDict = doc.catalog.lookup(PDFName.of('Names'));
    expect(namesDict).toBeDefined();
    const ef = (namesDict as never as { lookup: (n: PDFName) => unknown }).lookup(
      PDFName.of('EmbeddedFiles'),
    );
    const nameArr = (ef as never as { lookup: (n: PDFName) => unknown }).lookup(
      PDFName.of('Names'),
    );
    const fileSpec = (nameArr as never as { lookup: (i: number) => unknown }).lookup(1);
    (fileSpec as { delete: (n: PDFName) => void }).delete(PDFName.of('AFRelationship'));

    const facts = extractAllFacts(doc);
    const result = evaluate(facts);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_3:6.8:3');
  });

  it('fx:DocumentFileName ≠ attachment name → fails ZUGFeRD:fx:DocumentFileName', async () => {
    // Embed with filename "factur-x.xml" but XMP declares a different name.
    // embedXml keeps them in sync, so craft a mismatch by overriding the XMP
    // via a second embed with a deliberately wrong filename mapping is awkward;
    // instead mutate the loaded doc's attachment name in the name tree.
    const out = await embedXml(await minimalPdf(), SAMPLE_XML, { filename: 'factur-x.xml' });
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    const facts = extractAllFacts(doc);
    // sanity: in sync → no mismatch
    expect(facts.xmp.documentFileName).toBe('factur-x.xml');
    expect(facts.attachmentFilename).toBe('factur-x.xml');

    // Force a mismatch on the extracted facts and re-evaluate the engine.
    // The cross-check is set-based, so override the full name set too.
    const mismatched = {
      ...facts,
      attachmentFilename: 'other.xml',
      attachmentFilenames: ['other.xml'],
    };
    const result = evaluate(mismatched);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ZUGFeRD:fx:DocumentFileName');
  });

  it('multi-instance: two file specs, one missing AFRelationship → fail on exactly one', async () => {
    // The engine must evaluate each veraPDF rule against EVERY instance in its
    // PropertyBag[] (Pattern 3 / Pitfall 6). Build facts with two
    // CosFileSpecification instances: one valid, one missing AFRelationship.
    const base = await extractAllFacts(
      await PDFDocument.load(await embedXml(await minimalPdf(), SAMPLE_XML), {
        updateMetadata: false,
      }),
    );
    const facts = {
      ...base,
      byType: {
        ...base.byType,
        CosFileSpecification: [
          { AFRelationship: 'Alternative', isAssociatedFile: true, name: 'factur-x.xml' },
          { AFRelationship: null, isAssociatedFile: true, name: 'second.xml' },
        ],
      },
    };
    const result = evaluate(facts);
    const failing = result.issues.filter((i) => i.ruleId === 'ISO_19005_3:6.8:3');
    // exactly one of the two filespecs violates the AFRelationship rule
    expect(failing.length).toBe(1);
  });

  it('multi-instance: both file specs valid → AFRelationship rule does not fire', async () => {
    const base = await extractAllFacts(
      await PDFDocument.load(await embedXml(await minimalPdf(), SAMPLE_XML), {
        updateMetadata: false,
      }),
    );
    const facts = {
      ...base,
      byType: {
        ...base.byType,
        CosFileSpecification: [
          { AFRelationship: 'Alternative', isAssociatedFile: true, name: 'a.xml' },
          { AFRelationship: 'Alternative', isAssociatedFile: true, name: 'b.xml' },
        ],
      },
    };
    const result = evaluate(facts);
    const failing = result.issues.filter((i) => i.ruleId === 'ISO_19005_3:6.8:3');
    expect(failing.length).toBe(0);
  });

  it('plain PDF (no embedded file) → ZUGFeRD embedded-file + af-array checks fire', async () => {
    const result = await validatePdfA(await minimalPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ZUGFeRD:embedded-file');
    expect(ids).toContain('ZUGFeRD:af-array');
  });

  it('extractor yields one CosFileSpecification bag per real embedded file', async () => {
    // Two attachments on a fresh document produce a flat 2-pair Names array and
    // a 2-entry /AF array; the extractor must surface both as associated files.
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    await doc.attach(Buffer.from('<a/>'), 'first.xml', {
      mimeType: 'application/xml',
      afRelationship: PdfLibAFRelationship.Alternative,
    });
    await doc.attach(Buffer.from('<b/>'), 'second.xml', {
      mimeType: 'application/xml',
      afRelationship: PdfLibAFRelationship.Alternative,
    });
    const bytes = await doc.save({ useObjectStreams: false });

    const loaded = await PDFDocument.load(bytes, { updateMetadata: false });
    const facts = await extractAllFacts(loaded);
    expect(facts.byType.CosFileSpecification.length).toBe(2);
    expect(facts.byType.EmbeddedFile.length).toBe(2);
    // both are referenced from /AF → associated, and both have AFRelationship
    for (const bag of facts.byType.CosFileSpecification) {
      expect(bag.isAssociatedFile).toBe(true);
      expect(bag.AFRelationship).toBe('Alternative');
    }
  });
});
