import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import type { Invoice } from '../../src/model/invoice.js';
import { ZugferdProfile, InvoiceType } from '../../src/model/invoice.js';
import { TaxCategoryCode } from '../../src/model/tax.js';

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------

/** Standard invoice line — sample Service Fees, 19% VAT */
const standardLine = {
  id: '1',
  product: {
    name: 'Service Fees',
    unitCode: 'C62',
    vatCategoryCode: TaxCategoryCode.S,
    vatRatePercent: new Decimal('19'),
  },
  quantity: new Decimal('1'),
  unitPrice: new Decimal('1100.00'),
};

/** Reverse-charge line — same product, AE category, 0% */
const reverseChargeLine = {
  id: '1',
  product: {
    name: 'Service Fees',
    unitCode: 'C62',
    vatCategoryCode: TaxCategoryCode.AE,
    vatRatePercent: new Decimal('0'),
  },
  quantity: new Decimal('1'),
  unitPrice: new Decimal('1100.00'),
};

/** Shared seller — Muster Software GmbH */
const seller = {
  name: 'Muster Software GmbH',
  address: {
    street: 'Musterstrasse 1',
    city: 'Berlin',
    zip: '10117',
    countryCode: 'DE',
  },
  vatId: 'DE111111125',
  bankDetails: {
    iban: 'DE02120300000000202051',
    bic: 'BYLADEM1001',
  },
};

/** Shared buyer — Hotel Beispiel GmbH */
const buyer = {
  name: 'Hotel Beispiel GmbH',
  address: {
    street: 'Hotelstrasse 15',
    city: 'Muenchen',
    zip: '80333',
    countryCode: 'DE',
  },
  vatId: 'DE123456789',
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Invoice model — standard 19% VAT', () => {
  const invoice: Invoice = {
    header: {
      id: 'RE-2024-001',
      typeCode: InvoiceType.INVOICE,
      issueDate: new Date('2024-01-15'),
      currency: 'EUR',
      buyerReference: 'BUYER-REF-001',
    },
    seller,
    buyer,
    lines: [standardLine],
    taxBreakdowns: [
      {
        categoryCode: TaxCategoryCode.S,
        ratePercent: new Decimal('19'),
        basisAmount: new Decimal('1100.00'),
        calculatedAmount: new Decimal('209.00'),
      },
    ],
    paymentMeans: {
      typeCode: '58',
      payeeIban: 'DE02120300000000202051',
      payeeBic: 'BYLADEM1001',
    },
    paymentTerms: {
      description: 'Zahlbar sofort ohne Abzug',
      dueDate: new Date('2024-02-14'),
    },
  };

  it('constructs without TypeScript errors', () => {
    expect(invoice).toBeDefined();
  });

  it('header typeCode is InvoiceType.INVOICE (380)', () => {
    expect(invoice.header.typeCode).toBe('380');
    expect(invoice.header.typeCode).toBe(InvoiceType.INVOICE);
  });

  it('seller bankDetails IBAN is accessible', () => {
    expect(invoice.seller.bankDetails?.iban).toBe('DE02120300000000202051');
  });

  it('seller bankDetails BIC is accessible', () => {
    expect(invoice.seller.bankDetails?.bic).toBe('BYLADEM1001');
  });

  it('line product vatCategoryCode is TaxCategoryCode.S', () => {
    expect(invoice.lines[0].product.vatCategoryCode).toBe(TaxCategoryCode.S);
  });

  it('line vatRatePercent is 19', () => {
    expect(invoice.lines[0].product.vatRatePercent.toNumber()).toBe(19);
  });

  it('tax breakdown calculatedAmount is 209.00', () => {
    expect(invoice.taxBreakdowns[0].calculatedAmount.toFixed(2)).toBe('209.00');
  });
});

describe('Invoice model — reverse charge (AE, 0% VAT)', () => {
  const invoice: Invoice = {
    header: {
      id: 'RE-2024-002',
      typeCode: InvoiceType.INVOICE,
      issueDate: new Date('2024-01-15'),
      currency: 'EUR',
    },
    seller,
    buyer,
    lines: [reverseChargeLine],
    taxBreakdowns: [
      {
        categoryCode: TaxCategoryCode.AE,
        ratePercent: new Decimal('0'),
        basisAmount: new Decimal('1100.00'),
        calculatedAmount: new Decimal('0.00'),
        exemptionReason: 'Reverse charge',
        exemptionReasonCode: 'VATEX-EU-AE',
      },
    ],
  };

  it('constructs without TypeScript errors', () => {
    expect(invoice).toBeDefined();
  });

  it('reverse charge line has AE category code', () => {
    expect(invoice.lines[0].product.vatCategoryCode).toBe(TaxCategoryCode.AE);
  });

  it('reverse charge line has 0% VAT rate', () => {
    expect(invoice.lines[0].product.vatRatePercent.toNumber()).toBe(0);
  });

  it('tax breakdown for AE has calculatedAmount 0.00', () => {
    expect(invoice.taxBreakdowns[0].calculatedAmount.toFixed(2)).toBe('0.00');
  });

  it('tax breakdown has exemptionReason', () => {
    expect(invoice.taxBreakdowns[0].exemptionReason).toBe('Reverse charge');
  });
});

describe('TaxCategoryCode enum — all 7 values', () => {
  it('S is assignable', () => expect(TaxCategoryCode.S).toBe('S'));
  it('Z is assignable', () => expect(TaxCategoryCode.Z).toBe('Z'));
  it('E is assignable', () => expect(TaxCategoryCode.E).toBe('E'));
  it('AE is assignable', () => expect(TaxCategoryCode.AE).toBe('AE'));
  it('IC is assignable', () => expect(TaxCategoryCode.IC).toBe('IC'));
  it('G is assignable', () => expect(TaxCategoryCode.G).toBe('G'));
  it('O is assignable', () => expect(TaxCategoryCode.O).toBe('O'));
});

describe('InvoiceType enum — all 4 document type codes', () => {
  it('INVOICE is 380', () => expect(InvoiceType.INVOICE).toBe('380'));
  it('CANCELLATION is 381', () => expect(InvoiceType.CANCELLATION).toBe('381'));
  it('CORRECTION is 384', () => expect(InvoiceType.CORRECTION).toBe('384'));
  it('CREDIT_NOTE is 389', () => expect(InvoiceType.CREDIT_NOTE).toBe('389'));
});

describe('ZugferdProfile enum', () => {
  it('all 5 profiles exist', () => {
    expect(ZugferdProfile.MINIMUM).toBe('MINIMUM');
    expect(ZugferdProfile.BASICWL).toBe('BASICWL');
    expect(ZugferdProfile.BASIC).toBe('BASIC');
    expect(ZugferdProfile.EN16931).toBe('EN16931');
    expect(ZugferdProfile.EXTENDED).toBe('EXTENDED');
  });
});
