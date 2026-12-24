/**
 * XML validation tests (VALX-01, VALX-03, VALX-05).
 *
 * The EN16931 golden must pass BOTH XSD and EN16931 Schematron — this is the
 * project's core compliance promise. Profiles that omit line items
 * (MINIMUM, BASICWL) are validated for XSD structure.
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { validateXml, validateCiiXsd } from '../../src/validator/index.js';
import { ZugferdProfile, InvoiceType } from '../../src/model/invoice.js';
import type { Invoice } from '../../src/model/invoice.js';
import { TaxCategoryCode } from '../../src/model/tax.js';
import { serializeToXml } from '../../src/serializer/cii.js';

const golden = (p: string) =>
  fs.readFileSync(path.join(__dirname, '../golden', p), 'utf-8');

describe('CII XSD validation (VALX-01)', () => {
  // All five CII profiles are XSD-compliant against the vendored Factur-X 1.08
  // schema set.
  const cases: Array<[string, ZugferdProfile]> = [
    ['minimum/invoice.xml', ZugferdProfile.MINIMUM],
    ['basicwl/invoice.xml', ZugferdProfile.BASICWL],
    ['basic/invoice.xml', ZugferdProfile.BASIC],
    ['en16931/invoice.xml', ZugferdProfile.EN16931],
    ['extended/invoice.xml', ZugferdProfile.EXTENDED],
  ];
  for (const [file, profile] of cases) {
    it(`${file} passes Factur-X XSD`, async () => {
      const res = await validateCiiXsd(golden(file), profile);
      if (!res.valid) console.error(file, 'XSD issues:', res.issues.slice(0, 8));
      expect(res.valid).toBe(true);
    }, 30000);
  }
});

describe('EN16931 Schematron + structured result (VALX-03, VALX-05)', () => {
  it('en16931 golden passes XSD + EN16931 Schematron with zero errors', async () => {
    const res = await validateXml(golden('en16931/invoice.xml'));
    const errors = res.issues.filter((i) => i.severity === 'error');
    if (errors.length) console.error('en16931 errors:', errors.slice(0, 10));
    expect(errors).toEqual([]);
    expect(res.valid).toBe(true);
  }, 30000);

  // Regression guard for the BT-110 currencyID fix. Every CII golden is a
  // zero-tax reverse-charge (AE) invoice, where TaxBasis + 0 = Grand holds even
  // without @currencyID on TaxTotalAmount — so BR-CO-15 never tripped. This is
  // the first NON-zero-tax CII case: with 19% VAT, omitting @currencyID makes
  // strict BR-CO-15 read the tax total as 0 and falsely fail.
  it('non-zero-tax (S 19%) EN16931 invoice passes Schematron (BR-CO-15)', async () => {
    const invoice: Invoice = {
      header: {
        id: 'RE-2026-000777',
        typeCode: InvoiceType.INVOICE,
        issueDate: new Date('2026-06-09'),
        deliveryDate: new Date('2026-06-09'),
        currency: 'EUR',
      },
      seller: {
        name: 'Muster Software GmbH',
        address: { street: 'Musterstrasse 1', city: 'Berlin', zip: '10117', countryCode: 'DE' },
        vatId: 'DE111111125',
        electronicAddress: { value: 'rechnung@example.com', scheme: 'EM' },
        bankDetails: { iban: 'DE02120300000000202051', bic: 'BYLADEM1001' },
      },
      buyer: {
        name: 'Hotel Beispiel GmbH',
        address: { street: 'Hotelstrasse 15', city: 'Muenchen', zip: '80333', countryCode: 'DE' },
        vatId: 'DE123456789',
        electronicAddress: { value: 'rechnung@hotel-beispiel.de', scheme: 'EM' },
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
        },
      ],
      taxBreakdowns: [
        {
          categoryCode: TaxCategoryCode.S,
          ratePercent: new Decimal('19'),
          basisAmount: new Decimal('1000.00'),
          calculatedAmount: new Decimal('190.00'),
        },
      ],
      paymentMeans: { typeCode: '30', payeeIban: 'DE02120300000000202051', payeeBic: 'BYLADEM1001' },
      paymentTerms: { description: 'Zahlbar 14 Tage netto', dueDate: new Date('2026-06-23') },
    };
    const xml = serializeToXml(invoice, ZugferdProfile.EN16931);
    expect(xml).toContain('<ram:TaxTotalAmount currencyID="EUR">190.00</ram:TaxTotalAmount>');
    const res = await validateXml(xml);
    const errors = res.issues.filter((i) => i.severity === 'error');
    if (errors.length) console.error('19% invoice errors:', errors.slice(0, 10));
    expect(errors).toEqual([]);
    expect(res.valid).toBe(true);
  }, 30000);

  it('reports structured issues with ruleId + source for an invalid doc', async () => {
    const broken = golden('en16931/invoice.xml').replace(
      /<ram:GrandTotalAmount>[^<]*<\/ram:GrandTotalAmount>/,
      '<ram:GrandTotalAmount>999999.99</ram:GrandTotalAmount>',
    );
    const res = await validateXml(broken);
    expect(res.valid).toBe(false);
    expect(res.issues.length).toBeGreaterThan(0);
    expect(res.issues.every((i) => typeof i.message === 'string' && i.source)).toBe(true);
  }, 30000);
});
