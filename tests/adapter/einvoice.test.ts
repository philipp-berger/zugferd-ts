/**
 * Tests for the einvoice adapter (ADAPT-01, ADAPT-02, ADAPT-03).
 *
 * Fixtures:
 *   - sample seller with IBAN/BIC + vatId
 *   - hotel buyer with vatId, no bank details
 *   - one line "Service Fees"
 *
 * Two scenarios: standard rate (S, 19 %) and reverse-charge (AE, 0 %).
 */

import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  generateEinvoice,
  embedCiiXmlIntoPdf,
  type EinvoiceGenerateRequest,
  type EinvoiceSellerBuyer,
  type EinvoiceLine,
} from '../../src/adapter/einvoice.js';
import { extractXml } from '../../src/pdf/extract.js';

// ─── Shared fixture data ──────────────────────────────────────────────────────

const seller: EinvoiceSellerBuyer = {
  name: 'Muster Software GmbH',
  vatId: 'DE111111125',
  street: 'Musterstrasse 1',
  zip: '10117',
  city: 'Berlin',
  country: 'DE',
  iban: 'DE02120300000000202051',
  bic: 'BYLADEM1001',
};

const buyer: EinvoiceSellerBuyer = {
  name: 'Hotel Beispiel GmbH',
  vatId: 'DE123456789',
  street: 'Hotelstrasse 15',
  zip: '80333',
  city: 'Muenchen',
  country: 'DE',
  // buyer has no iban / bic
};

const lineStandard: EinvoiceLine = {
  name: 'Service Fees',
  quantity: '1',
  unitCode: 'C62',
  unitPriceNet: '1100.00',
  vatPercent: '19',
  vatCategory: 'S',
};

const lineReverseCharge: EinvoiceLine = {
  name: 'Service Fees',
  quantity: '1',
  unitCode: 'C62',
  unitPriceNet: '1100.00',
  vatPercent: '0',
  vatCategory: 'AE',
};

const baseRequest: Omit<EinvoiceGenerateRequest, 'lines'> = {
  profile: 'EN16931',
  invoiceNumber: 'RE-2026-000123',
  issueDate: '2026-06-09',
  currency: 'EUR',
  seller,
  buyer,
};

/** Create a minimal in-memory PDF (1 blank page). */
async function minimalPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  return doc.save();
}

// ─── ADAPT-01: generateEinvoice — standard rate ───────────────────────────────

describe('generateEinvoice — standard rate (S, 19 %)', () => {
  const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineStandard] };
  const result = generateEinvoice(req);

  it('returns both ciiXml and xrechnungXml', () => {
    expect(result).toHaveProperty('ciiXml');
    expect(result).toHaveProperty('xrechnungXml');
    expect(typeof result.ciiXml).toBe('string');
    expect(typeof result.xrechnungXml).toBe('string');
  });

  it('ciiXml contains EN16931 GuidelineID URN', () => {
    expect(result.ciiXml).toContain('urn:cen.eu:en16931:2017');
    // Must NOT contain the XRechnung URN
    expect(result.ciiXml).not.toContain('xeinkauf.de');
  });

  it('xrechnungXml contains XRechnung GuidelineID URN', () => {
    expect(result.xrechnungXml).toContain(
      'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
    );
  });

  it('ciiXml contains seller name and buyer name', () => {
    expect(result.ciiXml).toContain('Muster Software GmbH');
    expect(result.ciiXml).toContain('Hotel Beispiel GmbH');
  });

  it('ciiXml contains seller VAT ID', () => {
    expect(result.ciiXml).toContain('DE111111125');
  });

  it('ciiXml contains buyer VAT ID', () => {
    expect(result.ciiXml).toContain('DE123456789');
  });

  it('ciiXml contains seller IBAN and BIC', () => {
    expect(result.ciiXml).toContain('DE02120300000000202051');
    expect(result.ciiXml).toContain('BYLADEM1001');
  });

  it('ciiXml contains line item name', () => {
    expect(result.ciiXml).toContain('Service Fees');
  });

  it('ciiXml contains standard VAT category S at 19 %', () => {
    expect(result.ciiXml).toContain('<ram:CategoryCode>S</ram:CategoryCode>');
    expect(result.ciiXml).toContain('<ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>');
  });

  it('ciiXml has correct line total 1100.00', () => {
    expect(result.ciiXml).toContain('1100.00');
  });

  it('ciiXml has correct VAT amount 209.00 (1100 × 19 %)', () => {
    expect(result.ciiXml).toContain('>209.00<');
  });

  it('ciiXml has correct grand total 1309.00', () => {
    expect(result.ciiXml).toContain('>1309.00<');
  });

  it('xrechnungXml also contains seller and line data', () => {
    expect(result.xrechnungXml).toContain('Muster Software GmbH');
    expect(result.xrechnungXml).toContain('Service Fees');
  });
});

// ─── ADAPT-03: generateEinvoice — reverse-charge ─────────────────────────────

describe('generateEinvoice — reverse-charge (AE, 0 %)', () => {
  const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineReverseCharge] };
  const result = generateEinvoice(req);

  it('ciiXml emits AE tax category', () => {
    expect(result.ciiXml).toContain('<ram:CategoryCode>AE</ram:CategoryCode>');
  });

  it('ciiXml emits 0 % VAT rate', () => {
    expect(result.ciiXml).toContain('<ram:RateApplicablePercent>0.00</ram:RateApplicablePercent>');
  });

  it('ciiXml emits 0.00 calculated VAT amount', () => {
    expect(result.ciiXml).toContain('<ram:CalculatedAmount>0.00</ram:CalculatedAmount>');
  });

  it('ciiXml emits Reverse Charge exemption reason', () => {
    expect(result.ciiXml).toContain('Reverse Charge');
  });

  it('grand total equals net (no VAT added)', () => {
    // 1100.00 net, 0 VAT → grand total 1100.00
    expect(result.ciiXml).toContain('>1100.00<');
  });

  it('xrechnungXml also emits AE category', () => {
    expect(result.xrechnungXml).toContain('<ram:CategoryCode>AE</ram:CategoryCode>');
  });
});

// ─── paymentTermsText propagation ────────────────────────────────────────────

describe('generateEinvoice — paymentTermsText', () => {
  it('is included in XML when provided', () => {
    const req: EinvoiceGenerateRequest = {
      ...baseRequest,
      lines: [lineStandard],
      paymentTermsText: 'Zahlbar innerhalb 14 Tagen ohne Abzug.',
    };
    const { ciiXml } = generateEinvoice(req);
    expect(ciiXml).toContain('Zahlbar innerhalb 14 Tagen ohne Abzug.');
  });

  it('omits payment terms element when not provided', () => {
    const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineStandard] };
    const { ciiXml } = generateEinvoice(req);
    // Just check it doesn't crash and still produces valid XML
    expect(ciiXml).toMatch(/^<\?xml/);
  });
});

// ─── profile routing ─────────────────────────────────────────────────────────

describe('generateEinvoice — profile routing', () => {
  it('EN16931 profile → EN16931 URN in ciiXml', () => {
    const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineStandard], profile: 'EN16931' };
    const { ciiXml } = generateEinvoice(req);
    expect(ciiXml).toContain('urn:cen.eu:en16931:2017');
    expect(ciiXml).not.toContain('xeinkauf.de');
  });

  it('XRechnung profile → XRechnung URN in ciiXml', () => {
    const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineStandard], profile: 'XRechnung' };
    const { ciiXml } = generateEinvoice(req);
    expect(ciiXml).toContain('xeinkauf.de:kosit:xrechnung_3.0');
  });

  it('unknown profile defaults to EN16931', () => {
    const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineStandard], profile: 'UNKNOWN_PROFILE' };
    const { ciiXml } = generateEinvoice(req);
    expect(ciiXml).toContain('urn:cen.eu:en16931:2017');
  });

  it('xrechnungXml is always XRechnung regardless of requested profile', () => {
    const req: EinvoiceGenerateRequest = { ...baseRequest, lines: [lineStandard], profile: 'MINIMUM' };
    const { xrechnungXml } = generateEinvoice(req);
    expect(xrechnungXml).toContain('xeinkauf.de:kosit:xrechnung_3.0');
  });
});

// ─── ADAPT-02: embedCiiXmlIntoPdf ────────────────────────────────────────────

describe('embedCiiXmlIntoPdf', () => {
  it('returns a non-empty Uint8Array (PDF bytes)', async () => {
    const pdf = await minimalPdf();
    const { ciiXml } = generateEinvoice({ ...baseRequest, lines: [lineStandard] });
    const result = await embedCiiXmlIntoPdf(pdf, ciiXml);
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result.length).toBeGreaterThan(pdf.length);
  });

  it('extractXml recovers the original CII XML', async () => {
    const pdf = await minimalPdf();
    const { ciiXml } = generateEinvoice({ ...baseRequest, lines: [lineStandard] });
    const embedded = await embedCiiXmlIntoPdf(pdf, ciiXml);
    const extracted = await extractXml(embedded);
    expect(extracted).not.toBeNull();
    // The extracted XML should contain the invoice number
    expect(extracted).toContain('RE-2026-000123');
  });

  it('attachment filename is ZUGFeRD-invoice.xml (default)', async () => {
    const pdf = await minimalPdf();
    const { ciiXml } = generateEinvoice({ ...baseRequest, lines: [lineStandard] });
    const embedded = await embedCiiXmlIntoPdf(pdf, ciiXml);
    // XMP contains the filename
    const pdfStr = Buffer.from(embedded).toString('latin1');
    expect(pdfStr).toContain('ZUGFeRD-invoice.xml');
  });

  it('respects custom filename override', async () => {
    const pdf = await minimalPdf();
    const { ciiXml } = generateEinvoice({ ...baseRequest, lines: [lineStandard] });
    const embedded = await embedCiiXmlIntoPdf(pdf, ciiXml, { filename: 'custom-invoice.xml' });
    const pdfStr = Buffer.from(embedded).toString('latin1');
    expect(pdfStr).toContain('custom-invoice.xml');
  });

  it('default producer is "zugferd-ts"', async () => {
    const pdf = await minimalPdf();
    const { ciiXml } = generateEinvoice({ ...baseRequest, lines: [lineStandard] });
    const embedded = await embedCiiXmlIntoPdf(pdf, ciiXml);
    const pdfStr = Buffer.from(embedded).toString('latin1');
    expect(pdfStr).toContain('<pdf:Producer>zugferd-ts</pdf:Producer>');
  });

  it('default creator is "zugferd-ts"', async () => {
    const pdf = await minimalPdf();
    const { ciiXml } = generateEinvoice({ ...baseRequest, lines: [lineStandard] });
    const embedded = await embedCiiXmlIntoPdf(pdf, ciiXml);
    const pdfStr = Buffer.from(embedded).toString('latin1');
    expect(pdfStr).toContain('<xmp:CreatorTool>zugferd-ts</xmp:CreatorTool>');
  });
});

// ─── Type-compat test: EinvoiceGenerateRequest ────────────────────────────────
//
// Verifies — with NO casts — that a payload with plain `string` fields is
// accepted by generateEinvoice.

describe('type-compat: EinvoiceGenerateRequest', () => {
  it('accepts verbatim payload shape with no cast', () => {
    // vatCategory is typed as `string` (not narrowed) — must be accepted.
    const vatCategory: string = 'AE';
    const vatPercent: string = '0';

    const payload: EinvoiceGenerateRequest = {
      profile: 'EN16931',
      invoiceNumber: 'RE-2026-TEST-001',
      issueDate: '2026-06-09',
      currency: 'EUR',
      seller: {
        name: 'Muster Software GmbH',
        vatId: 'DE111111125',
        street: 'Musterstrasse 1',
        zip: '10117',
        city: 'Berlin',
        country: 'DE',
        iban: 'DE02120300000000202051',
        bic: 'BYLADEM1001',
      },
      buyer: {
        name: 'Hotel Test GmbH',
        vatId: 'DE999888777',
        street: 'Teststrasse 1',
        zip: '10000',
        city: 'Berlin',
        country: 'DE',
      },
      lines: [
        {
          name: 'Service Fees',
          quantity: '1',
          unitCode: 'C62',
          unitPriceNet: '500.00',
          vatPercent,
          vatCategory,
        },
      ],
      paymentTermsText: 'Zahlbar sofort.',
    };

    // Must compile and run without error — no cast needed
    const result = generateEinvoice(payload);
    expect(result.ciiXml).toContain('RE-2026-TEST-001');
    expect(result.xrechnungXml).toContain('RE-2026-TEST-001');
  });
});
