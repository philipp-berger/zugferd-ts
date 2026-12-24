/**
 * Unified receiver tests (PARSE-05) — accepts a ZUGFeRD PDF or a standalone
 * XRechnung XML string and returns the typed Invoice.
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  receiveInvoice,
  parseInvoiceXml,
  detectXmlSyntax,
} from '../src/receiver.js';
import { embedXml } from '../src/pdf/embedder.js';

const read = (p: string) => fs.readFileSync(path.join(__dirname, p), 'utf-8');
const ciiXml = () => read('golden/en16931/invoice.xml');
const ublXml = () => read('golden/ubl/invoice.xml');

describe('detectXmlSyntax', () => {
  it('detects CII', () => expect(detectXmlSyntax(ciiXml())).toBe('cii'));
  it('detects UBL', () => expect(detectXmlSyntax(ublXml())).toBe('ubl'));
  it('throws on non-einvoice XML', () =>
    expect(() => detectXmlSyntax('<foo/>')).toThrow());
});

describe('parseInvoiceXml — string syntax dispatch', () => {
  it('parses a CII XML string', () => {
    const inv = parseInvoiceXml(ciiXml());
    expect(inv.header.id).toBe('RE-2026-000123');
  });
  it('parses a UBL XML string', () => {
    const inv = parseInvoiceXml(ublXml());
    expect(inv.seller.name).toBeTruthy();
  });
});

describe('receiveInvoice — unified entry (PARSE-05)', () => {
  it('receives a standalone CII XRechnung XML string', async () => {
    const inv = await receiveInvoice(ciiXml());
    expect(inv.header.id).toBe('RE-2026-000123');
  });

  it('receives a standalone UBL XRechnung XML string', async () => {
    const inv = await receiveInvoice(ublXml());
    expect(inv.seller.name).toBeTruthy();
  });

  it('receives a ZUGFeRD PDF (embed → receive round-trip)', async () => {
    const base = await PDFDocument.create();
    base.addPage();
    const pdfBytes = await embedXml(await base.save(), ciiXml());
    const inv = await receiveInvoice(pdfBytes);
    expect(inv.header.id).toBe('RE-2026-000123');
  });

  it('throws on binary input that is not a PDF', async () => {
    await expect(
      receiveInvoice(new Uint8Array([1, 2, 3, 4])),
    ).rejects.toThrow(/not a PDF/);
  });
});
