/**
 * Unified receiver entry point (PARSE-05).
 *
 * Accepts either:
 *  - a ZUGFeRD/Factur-X **PDF** (binary `Uint8Array`) — the embedded
 *    `factur-x.xml` is extracted and parsed; or
 *  - a standalone **XRechnung XML string** — CII or UBL syntax, auto-detected.
 *
 * Returns the typed {@link Invoice} in every case.
 */
import type { Invoice } from './model/invoice.js';
import { extractXml } from './pdf/extract.js';
import { parseCiiXml } from './parser/cii.js';
import { parseUblXml } from './parser/ubl.js';

export type ReceiverInput = Uint8Array | string;

/** Detected e-invoice representation. */
export type EinvoiceSyntax = 'cii' | 'ubl';

/**
 * Detect whether an XML string is CII (UN/CEFACT CrossIndustryInvoice) or
 * UBL (oasis Invoice/CreditNote) by inspecting the root element / namespaces.
 */
export function detectXmlSyntax(xml: string): EinvoiceSyntax {
  const head = xml.slice(0, 4000);
  if (/CrossIndustryInvoice/.test(head)) return 'cii';
  if (
    /urn:oasis:names:specification:ubl/.test(head) ||
    /<(?:\w+:)?(?:Invoice|CreditNote)[\s>]/.test(head)
  ) {
    return 'ubl';
  }
  throw new Error(
    'Unrecognized e-invoice XML: neither CII (CrossIndustryInvoice) nor UBL (Invoice/CreditNote) root detected',
  );
}

/** Parse an e-invoice XML string (CII or UBL, auto-detected) into an Invoice. */
export function parseInvoiceXml(xml: string): Invoice {
  return detectXmlSyntax(xml) === 'ubl' ? parseUblXml(xml) : parseCiiXml(xml);
}

/** True when the input looks like binary PDF bytes (starts with `%PDF-`). */
function isPdfBytes(input: ReceiverInput): input is Uint8Array {
  if (typeof input === 'string') return false;
  // %PDF = 0x25 0x50 0x44 0x46
  return (
    input.length >= 4 &&
    input[0] === 0x25 &&
    input[1] === 0x50 &&
    input[2] === 0x44 &&
    input[3] === 0x46
  );
}

/**
 * Receive an e-invoice from either a ZUGFeRD PDF (`Uint8Array`) or a
 * standalone XRechnung XML string, returning the typed {@link Invoice}.
 *
 * @throws if a PDF carries no embedded XML, or an XML string is neither CII nor UBL.
 */
export async function receiveInvoice(input: ReceiverInput): Promise<Invoice> {
  if (typeof input !== 'string') {
    if (!isPdfBytes(input)) {
      throw new Error(
        'receiveInvoice: binary input is not a PDF (missing %PDF- header). Pass a ZUGFeRD PDF or an XML string.',
      );
    }
    const xml = await extractXml(input);
    return parseInvoiceXml(xml);
  }
  return parseInvoiceXml(input);
}
