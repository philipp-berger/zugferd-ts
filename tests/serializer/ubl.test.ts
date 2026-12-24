/**
 * Tests for the UBL 2.1 serializer (GENXR-01, GENXR-02, GENXR-04).
 *
 * Structural assertions are the correctness gate.
 * Golden-file comparisons guard against regressions.
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { serializeToUbl } from '../../src/serializer/ubl.js';
import { InvoiceType } from '../../src/model/invoice.js';
import type { Invoice } from '../../src/model/invoice.js';
import { TaxCategoryCode } from '../../src/model/tax.js';
import { normalizeXml } from '../helpers/xml.js';

// ---------------------------------------------------------------------------
// Seed invoice — covers seller with VAT ID, buyer, one line with allowance,
// payment means with IBAN/BIC, explicit buyerReference.
// ---------------------------------------------------------------------------
const seedInvoice: Invoice = {
  header: {
    id: 'RE-2026-000123',
    typeCode: InvoiceType.INVOICE,
    issueDate: new Date('2026-06-08'),
    currency: 'EUR',
    buyerReference: '04011000-12345-03',
  },
  seller: {
    name: 'Muster Software GmbH',
    address: {
      street: 'Musterstrasse 1',
      city: 'Berlin',
      zip: '10117',
      countryCode: 'DE',
    },
    vatId: 'DE111111125',
    legalRegistrationId: 'HRB 100001',
  },
  buyer: {
    name: 'Bundesministerium Beispiel',
    address: {
      street: 'Behördenstrasse 1',
      city: 'Berlin',
      zip: '10115',
      countryCode: 'DE',
    },
    vatId: 'DE987654321',
  },
  lines: [
    {
      id: '1',
      product: {
        name: 'Service Fees',
        unitCode: 'C62',
        vatCategoryCode: TaxCategoryCode.S,
        vatRatePercent: new Decimal('19'),
      },
      quantity: new Decimal('1'),
      unitPrice: new Decimal('1000.00'),
      allowances: [
        {
          amount: new Decimal('100.00'),
          reason: 'Early payment discount',
        },
      ],
    },
  ],
  taxBreakdowns: [
    {
      categoryCode: TaxCategoryCode.S,
      ratePercent: new Decimal('19'),
      basisAmount: new Decimal('900.00'),
      calculatedAmount: new Decimal('171.00'),
    },
  ],
  paymentMeans: {
    typeCode: '30',
    payeeIban: 'DE02120300000000202051',
    payeeBic: 'BYLADEM1001',
  },
};

// CreditNote variant — same fields but typeCode 381
const creditNoteInvoice: Invoice = {
  ...seedInvoice,
  header: {
    ...seedInvoice.header,
    typeCode: InvoiceType.CANCELLATION,
  },
};

// Invoice with no buyerReference — triggers fallback
const noRefInvoice: Invoice = {
  ...seedInvoice,
  header: {
    ...seedInvoice.header,
    buyerReference: undefined,
  },
};

// ---------------------------------------------------------------------------
// Invoice tests (GENXR-01, GENXR-04)
// ---------------------------------------------------------------------------
describe('UBL Invoice serializer (GENXR-01, GENXR-04)', () => {
  const actual = serializeToUbl(seedInvoice);

  it('returns XML string starting with XML declaration', () => {
    expect(actual).toMatch(/^<\?xml/);
  });

  it('has ubl:Invoice root element', () => {
    expect(actual).toContain('<ubl:Invoice');
  });

  it('has cac and cbc namespace declarations', () => {
    expect(actual).toContain('xmlns:cac=');
    expect(actual).toContain('xmlns:cbc=');
  });

  it('contains exact CustomizationID URN (GENXR-04)', () => {
    expect(actual).toContain('cbc:CustomizationID');
    expect(actual).toContain(
      'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
    );
  });

  it('does not contain the old :standard: URN segment', () => {
    expect(actual).not.toContain('kosit:standard:');
  });

  it('contains exact ProfileID URN (GENXR-04)', () => {
    expect(actual).toContain('cbc:ProfileID');
    expect(actual).toContain('urn:fdc:peppol.eu:2017:poacc:billing:01:1.0');
  });

  it('contains invoice ID', () => {
    expect(actual).toContain('>RE-2026-000123<');
  });

  it('IssueDate is YYYY-MM-DD format, not YYYYMMDD (Pitfall 5)', () => {
    expect(actual).toContain('<cbc:IssueDate>2026-06-08</cbc:IssueDate>');
    // Must NOT appear as 8-digit YYYYMMDD
    expect(actual).not.toContain('>20260608<');
  });

  it('contains InvoiceTypeCode (not CreditNoteTypeCode)', () => {
    expect(actual).toContain('cbc:InvoiceTypeCode');
    expect(actual).not.toContain('cbc:CreditNoteTypeCode');
  });

  it('contains InvoicedQuantity (not CreditedQuantity)', () => {
    expect(actual).toContain('cbc:InvoicedQuantity');
    expect(actual).not.toContain('cbc:CreditedQuantity');
  });

  it('contains cac:InvoiceLine (not CreditNoteLine)', () => {
    expect(actual).toContain('cac:InvoiceLine');
    expect(actual).not.toContain('cac:CreditNoteLine');
  });

  it('contains BuyerReference', () => {
    expect(actual).toContain('04011000-12345-03');
  });

  it('contains seller name', () => {
    expect(actual).toContain('Muster Software GmbH');
  });

  it('contains seller VAT ID in PartyTaxScheme', () => {
    expect(actual).toContain('cac:PartyTaxScheme');
    expect(actual).toContain('DE111111125');
    expect(actual).toContain('VAT');
  });

  it('contains seller legal registration ID in PartyLegalEntity', () => {
    expect(actual).toContain('cac:PartyLegalEntity');
    expect(actual).toContain('HRB 100001');
  });

  it('contains buyer name', () => {
    expect(actual).toContain('Bundesministerium Beispiel');
  });

  it('contains IBAN in PayeeFinancialAccount', () => {
    expect(actual).toContain('cac:PayeeFinancialAccount');
    expect(actual).toContain('DE02120300000000202051');
  });

  it('contains BIC in FinancialInstitutionBranch', () => {
    expect(actual).toContain('cac:FinancialInstitutionBranch');
    expect(actual).toContain('BYLADEM1001');
  });

  it('line AllowanceCharge appears after cac:Price (inside Price block — Pitfall 7)', () => {
    const priceIdx = actual.indexOf('<cac:Price>');
    const acIdx = actual.indexOf('<cac:AllowanceCharge>', priceIdx);
    expect(priceIdx).toBeGreaterThan(-1);
    expect(acIdx).toBeGreaterThan(priceIdx);
  });

  it('InvoiceLine AllowanceCharge NOT present before cac:Price', () => {
    const invoiceLineIdx = actual.indexOf('<cac:InvoiceLine>');
    const priceIdx = actual.indexOf('<cac:Price>', invoiceLineIdx);
    const acBeforePrice = actual.indexOf('<cac:AllowanceCharge>', invoiceLineIdx);
    // AllowanceCharge must be at or after cac:Price
    expect(acBeforePrice).toBeGreaterThanOrEqual(priceIdx);
  });

  it('contains TaxTotal with TaxAmount', () => {
    expect(actual).toContain('cac:TaxTotal');
    expect(actual).toContain('cbc:TaxAmount');
  });

  it('contains LegalMonetaryTotal', () => {
    expect(actual).toContain('cac:LegalMonetaryTotal');
    expect(actual).toContain('cbc:PayableAmount');
  });

  it('has no comma-separated numeric values (Decimal safety)', () => {
    expect(actual).not.toMatch(/\d,\d/);
  });
});

// ---------------------------------------------------------------------------
// CreditNote tests (GENXR-02)
// ---------------------------------------------------------------------------
describe('UBL CreditNote serializer (GENXR-02)', () => {
  const actual = serializeToUbl(creditNoteInvoice);

  it('has ubl:CreditNote root element', () => {
    expect(actual).toContain('<ubl:CreditNote');
    expect(actual).not.toContain('<ubl:Invoice');
  });

  it('contains CreditNoteTypeCode (not InvoiceTypeCode — Pitfall 6)', () => {
    expect(actual).toContain('cbc:CreditNoteTypeCode');
    expect(actual).not.toContain('cbc:InvoiceTypeCode');
  });

  it('contains CreditedQuantity (not InvoicedQuantity — Pitfall 6)', () => {
    expect(actual).toContain('cbc:CreditedQuantity');
    expect(actual).not.toContain('cbc:InvoicedQuantity');
  });

  it('contains cac:CreditNoteLine (not InvoiceLine)', () => {
    expect(actual).toContain('cac:CreditNoteLine');
    expect(actual).not.toContain('cac:InvoiceLine');
  });

  it('still contains CustomizationID URN (GENXR-04)', () => {
    expect(actual).toContain(
      'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
    );
  });

  it('still contains ProfileID URN (GENXR-04)', () => {
    expect(actual).toContain('urn:fdc:peppol.eu:2017:poacc:billing:01:1.0');
  });
});

// ---------------------------------------------------------------------------
// BuyerReference fallback
// ---------------------------------------------------------------------------
describe('BuyerReference fallback', () => {
  it('emits fallback when buyerReference is absent', () => {
    const output = serializeToUbl(noRefInvoice);
    expect(output).toContain('Leitweg-Id nicht angegeben');
  });

  it('emits supplied buyerReference when present', () => {
    const output = serializeToUbl(seedInvoice);
    expect(output).toContain('04011000-12345-03');
    expect(output).not.toContain('Leitweg-Id nicht angegeben');
  });
});

// ---------------------------------------------------------------------------
// Golden file comparisons
// ---------------------------------------------------------------------------
describe('Golden file comparison', () => {
  const goldenDir = path.join(__dirname, '../golden/ubl');

  it('invoice.xml — matches or creates golden fixture', () => {
    const actual = serializeToUbl(seedInvoice);
    const goldenPath = path.join(goldenDir, 'invoice.xml');
    if (!fs.existsSync(goldenPath)) {
      fs.mkdirSync(goldenDir, { recursive: true });
      fs.writeFileSync(goldenPath, actual, 'utf-8');
      console.info('Created golden fixture:', goldenPath);
      return;
    }
    const expected = fs.readFileSync(goldenPath, 'utf-8');
    expect(normalizeXml(actual)).toBe(normalizeXml(expected));
  });

  it('creditnote.xml — matches or creates golden fixture', () => {
    const actual = serializeToUbl(creditNoteInvoice);
    const goldenPath = path.join(goldenDir, 'creditnote.xml');
    if (!fs.existsSync(goldenPath)) {
      fs.mkdirSync(goldenDir, { recursive: true });
      fs.writeFileSync(goldenPath, actual, 'utf-8');
      console.info('Created golden fixture:', goldenPath);
      return;
    }
    const expected = fs.readFileSync(goldenPath, 'utf-8');
    expect(normalizeXml(actual)).toBe(normalizeXml(expected));
  });
});
