/**
 * UBL round-trip fidelity tests (regression guard).
 *
 * Proves the UBL parser reads back the PaymentMeans, document-level
 * allowances/charges, and line-level allowances/charges that the serializer
 * emits — previously silently dropped.
 */
import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { serializeToUbl } from '../../src/serializer/ubl.js';
import { parseUblXml } from '../../src/parser/ubl.js';
import { InvoiceType } from '../../src/model/invoice.js';
import { TaxCategoryCode } from '../../src/model/tax.js';
import type { Invoice } from '../../src/model/invoice.js';

const seed: Invoice = {
  header: {
    id: 'RE-2026-000999',
    typeCode: InvoiceType.INVOICE,
    issueDate: new Date('2026-06-09'),
    currency: 'EUR',
    buyerReference: 'LEITWEG-123',
  },
  seller: {
    name: 'Muster Software GmbH',
    address: { street: 'Musterstrasse 1', city: 'Berlin', zip: '10117', countryCode: 'DE' },
    vatId: 'DE111111125',
    electronicAddress: { value: 'rechnung@example.com', scheme: 'EM' },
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
      product: { name: 'Item A', unitCode: 'C62', vatCategoryCode: TaxCategoryCode.STANDARD, vatRatePercent: new Decimal(19) },
      quantity: new Decimal(10),
      unitPrice: new Decimal(100),
      allowances: [{ amount: new Decimal(5), reason: 'line discount' }],
      charges: [{ amount: new Decimal(2), reason: 'line surcharge' }],
    },
  ],
  taxBreakdowns: [
    { categoryCode: TaxCategoryCode.STANDARD, ratePercent: new Decimal(19), basisAmount: new Decimal(997), calculatedAmount: new Decimal(189.43) },
  ],
  allowances: [{ amount: new Decimal(10), reason: 'document discount', taxCategoryCode: TaxCategoryCode.STANDARD, taxRatePercent: new Decimal(19) }],
  charges: [{ amount: new Decimal(20), reason: 'shipping', taxCategoryCode: TaxCategoryCode.STANDARD, taxRatePercent: new Decimal(19) }],
  paymentMeans: { typeCode: '58', paymentReference: 'RE-2026-000999', payeeIban: 'DE02120300000000202051', payeeBic: 'BYLADEM1001' },
};

describe('UBL round-trip fidelity (WR-1/2/3)', () => {
  const parsed = parseUblXml(serializeToUbl(seed));

  it('WR-1: PaymentMeans (IBAN/BIC/ref) survives', () => {
    expect(parsed.paymentMeans?.payeeIban).toBe('DE02120300000000202051');
    expect(parsed.paymentMeans?.payeeBic).toBe('BYLADEM1001');
    expect(parsed.paymentMeans?.typeCode).toBe('58');
    expect(parsed.paymentMeans?.paymentReference).toBe('RE-2026-000999');
  });

  it('WR-2: document-level allowances/charges survive', () => {
    expect(parsed.allowances?.[0]?.amount.toString()).toBe('10');
    expect(parsed.allowances?.[0]?.reason).toBe('document discount');
    expect(parsed.charges?.[0]?.amount.toString()).toBe('20');
    expect(parsed.charges?.[0]?.reason).toBe('shipping');
  });

  it('WR-3: line-level allowances/charges survive', () => {
    expect(parsed.lines[0]?.allowances?.[0]?.amount.toString()).toBe('5');
    expect(parsed.lines[0]?.charges?.[0]?.amount.toString()).toBe('2');
  });

  it('WR-4: electronic address (BT-34/BT-35 EndpointID) survives', () => {
    expect(parsed.seller.electronicAddress?.value).toBe('rechnung@example.com');
    expect(parsed.seller.electronicAddress?.scheme).toBe('EM');
    expect(parsed.buyer.electronicAddress?.value).toBe('rechnung@hotel-beispiel.de');
    expect(parsed.buyer.electronicAddress?.scheme).toBe('EM');
  });
});
