/**
 * Integration oracle for validatePdfA (VALPDF-02/03/04).
 *
 * POSITIVE: a PDF/A-3b produced by embedXml() over the golden EN16931 CII XML
 *           must validate with zero error-severity issues.
 * NEGATIVE: a plain PDF (no embed) must FAIL with the specific rule ids that
 *           prove the rules actually fire.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { embedXml } from '../../src/pdf/embedder.js';
import { validatePdfA } from '../../src/pdfa/index.js';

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

describe('validatePdfA — POSITIVE (embedder output)', () => {
  it('validates the embedder output with zero error issues', async () => {
    const bytes = await zugferdPdf();
    const result = await validatePdfA(bytes);
    const errors = result.issues.filter((i) => i.severity === 'error');
    if (errors.length > 0) {
      // surface failing rule ids for debugging if this ever regresses
      throw new Error(
        'Unexpected error issues:\n' +
          errors.map((e) => `  ${e.ruleId} — ${e.message}`).join('\n'),
      );
    }
    expect(result.valid).toBe(true);
    expect(errors).toHaveLength(0);
  });

  it('passes the ZUGFeRD embedded-file + fx:DocumentFileName checks', async () => {
    const bytes = await zugferdPdf();
    const result = await validatePdfA(bytes);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ZUGFeRD:embedded-file');
    expect(ids).not.toContain('ZUGFeRD:af-array');
    expect(ids).not.toContain('ZUGFeRD:fx:DocumentFileName');
  });

  it('passes the PDF/A-3b identification rules (part=3, conformance=B)', async () => {
    const bytes = await zugferdPdf();
    const result = await validatePdfA(bytes);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ISO_19005_3:6.6.4:2');
    expect(ids).not.toContain('ISO_19005_3:6.6.4:3');
  });

  it('passes the embedded-file MIME + AFRelationship + associated-file rules', async () => {
    const bytes = await zugferdPdf();
    const result = await validatePdfA(bytes);
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('ISO_19005_3:6.8:1');
    expect(ids).not.toContain('ISO_19005_3:6.8:3');
    expect(ids).not.toContain('ISO_19005_3:6.8:4');
  });
});

describe('validatePdfA — NEGATIVE (plain PDF)', () => {
  it('is invalid', async () => {
    const result = await validatePdfA(await minimalPdf());
    expect(result.valid).toBe(false);
  });

  it('fails missing XMP metadata (ISO_19005_1:6.7.2:1)', async () => {
    const result = await validatePdfA(await minimalPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.7.2:1');
  });

  it('fails missing PDF/A identification (MainXMPPackage / PDFAIdentification)', async () => {
    const result = await validatePdfA(await minimalPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.7.11:1');
    expect(ids).toContain('ISO_19005_3:6.6.4:2');
  });

  it('fails missing OutputIntent ICC profile (ISO_19005_1:6.2.2:1)', async () => {
    const result = await validatePdfA(await minimalPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ISO_19005_1:6.2.2:1');
  });

  it('fails missing embedded file and /AF (ZUGFeRD checks)', async () => {
    const result = await validatePdfA(await minimalPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).toContain('ZUGFeRD:embedded-file');
    expect(ids).toContain('ZUGFeRD:af-array');
  });
});

describe('validatePdfA — object-stream advisory (Pitfall 5)', () => {
  it('embedder output (useObjectStreams:false) emits no object-stream warning', async () => {
    const result = await validatePdfA(await zugferdPdf());
    const ids = result.issues.map((i) => i.ruleId);
    expect(ids).not.toContain('PDFA:object-stream');
  });

  it('a PDF saved with object streams gets an advisory warning that does not flip valid', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const bytes = await doc.save({ useObjectStreams: true });
    const result = await validatePdfA(bytes);
    const objStm = result.issues.find((i) => i.ruleId === 'PDFA:object-stream');
    expect(objStm).toBeDefined();
    expect(objStm?.severity).toBe('warning');
  });
});

describe('validatePdfA — result shape', () => {
  it('issues carry ruleId, severity, message and (for veraPDF rules) clause', async () => {
    const result = await validatePdfA(await minimalPdf());
    expect(Array.isArray(result.issues)).toBe(true);
    for (const issue of result.issues) {
      expect(typeof issue.ruleId).toBe('string');
      expect(['error', 'warning', 'notice']).toContain(issue.severity);
      expect(typeof issue.message).toBe('string');
    }
    const veraIssue = result.issues.find((i) => i.ruleId.startsWith('ISO_'));
    expect(veraIssue?.clause).toBeTruthy();
  });
});
