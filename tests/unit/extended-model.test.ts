/**
 * Unit tests for EXTENDED model extensions — SubLineItem on Item and
 * document-level Allowance/Charge on Invoice.
 *
 * GENCII-04 model prerequisite. Tests confirm the TypeScript types
 * compile and hold the expected data correctly.
 */
import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import type { Item, SubLineItem } from '../../src/model/item.js';
import type { Invoice } from '../../src/model/invoice.js';
import { ZugferdProfile, InvoiceType } from '../../src/model/invoice.js';
import { TaxCategoryCode } from '../../src/model/tax.js';

describe('SubLineItem model', () => {
  it('Item accepts subItems array', () => {
    const sub: SubLineItem = {
      id: '1.1',
      product: {
        name: 'Setup Fee',
        unitCode: 'C62',
        vatCategoryCode: TaxCategoryCode.AE,
        vatRatePercent: new Decimal('0'),
      },
      quantity: new Decimal('2'),
      unitPrice: new Decimal('50.00'),
    };

    const item: Item = {
      id: '1',
      product: {
        name: 'Service Fees',
        unitCode: 'C62',
        vatCategoryCode: TaxCategoryCode.AE,
        vatRatePercent: new Decimal('0'),
      },
      quantity: new Decimal('1'),
      unitPrice: new Decimal('1100.00'),
      subItems: [sub],
    };

    expect(item.subItems).toHaveLength(1);
    expect(item.subItems![0].id).toBe('1.1');
    expect(item.subItems![0].product.name).toBe('Setup Fee');
    expect(item.subItems![0].quantity.toNumber()).toBe(2);
    expect(item.subItems![0].unitPrice.toFixed(2)).toBe('50.00');
  });

  it('Item without subItems is valid (subItems is optional)', () => {
    const item: Item = {
      id: '1',
      product: {
        name: 'Simple Item',
        unitCode: 'C62',
        vatCategoryCode: TaxCategoryCode.S,
        vatRatePercent: new Decimal('19'),
      },
      quantity: new Decimal('1'),
      unitPrice: new Decimal('100.00'),
    };

    expect(item.subItems).toBeUndefined();
  });
});

describe('Invoice document-level allowances and charges', () => {
  it('Invoice accepts allowances array', () => {
    const invoice: Invoice = {
      header: {
        id: 'TEST-001',
        typeCode: InvoiceType.INVOICE,
        issueDate: new Date('2026-06-08'),
        currency: 'EUR',
      },
      seller: {
        name: 'Test Seller',
        address: { street: 'Street 1', city: 'Berlin', zip: '10115', countryCode: 'DE' },
      },
      buyer: {
        name: 'Test Buyer',
        address: { street: 'Street 2', city: 'Munich', zip: '80331', countryCode: 'DE' },
      },
      lines: [],
      taxBreakdowns: [],
      allowances: [
        {
          amount: new Decimal('100.00'),
          reason: 'Discount',
          taxCategoryCode: TaxCategoryCode.S,
          taxRatePercent: new Decimal('19'),
        },
      ],
    };

    expect(invoice.allowances).toHaveLength(1);
    expect(invoice.allowances![0].reason).toBe('Discount');
    expect(invoice.allowances![0].amount.toFixed(2)).toBe('100.00');
  });

  it('Invoice accepts charges array', () => {
    const invoice: Invoice = {
      header: {
        id: 'TEST-002',
        typeCode: InvoiceType.INVOICE,
        issueDate: new Date('2026-06-08'),
        currency: 'EUR',
      },
      seller: {
        name: 'Test Seller',
        address: { street: 'Street 1', city: 'Berlin', zip: '10115', countryCode: 'DE' },
      },
      buyer: {
        name: 'Test Buyer',
        address: { street: 'Street 2', city: 'Munich', zip: '80331', countryCode: 'DE' },
      },
      lines: [],
      taxBreakdowns: [],
      charges: [
        {
          amount: new Decimal('50.00'),
          reason: 'Processing Fee',
          taxCategoryCode: TaxCategoryCode.AE,
          taxRatePercent: new Decimal('0'),
        },
      ],
    };

    expect(invoice.charges).toHaveLength(1);
    expect(invoice.charges![0].reason).toBe('Processing Fee');
    expect(invoice.charges![0].amount.toFixed(2)).toBe('50.00');
    expect(invoice.charges![0].taxCategoryCode).toBe(TaxCategoryCode.AE);
  });
});

describe('ZugferdProfile enum includes EXTENDED', () => {
  it('EXTENDED is a valid profile value', () => {
    expect(ZugferdProfile.EXTENDED).toBeDefined();
    // All five profiles are present
    expect(Object.values(ZugferdProfile)).toContain(ZugferdProfile.MINIMUM);
    expect(Object.values(ZugferdProfile)).toContain(ZugferdProfile.BASICWL);
    expect(Object.values(ZugferdProfile)).toContain(ZugferdProfile.BASIC);
    expect(Object.values(ZugferdProfile)).toContain(ZugferdProfile.EN16931);
    expect(Object.values(ZugferdProfile)).toContain(ZugferdProfile.EXTENDED);
  });
});
