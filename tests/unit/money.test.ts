import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { toDecimalString, roundHalfUp, computeTotals } from '../../src/utils/money.js';

describe('toDecimalString', () => {
  it('rounds 119.005 to 119.01 (HALF_UP)', () => {
    expect(toDecimalString(new Decimal('119.005'), 2)).toBe('119.01');
  });

  it('rounds 119.004 to 119.00 (truncate toward even)', () => {
    expect(toDecimalString(new Decimal('119.004'), 2)).toBe('119.00');
  });

  it('zero-pads to 4 decimal places', () => {
    expect(toDecimalString(new Decimal('0.1'), 4)).toBe('0.1000');
  });

  it('zero-pads integer to 2 decimal places', () => {
    expect(toDecimalString(new Decimal('5'), 2)).toBe('5.00');
  });

  it('uses dot separator, never comma', () => {
    const result = toDecimalString(new Decimal('1234.56'), 2);
    expect(result).not.toContain(',');
    expect(result).toBe('1234.56');
  });
});

describe('roundHalfUp', () => {
  it('rounds 0.125 up to 0.13', () => {
    expect(roundHalfUp(new Decimal('0.125'), 2).toFixed(2)).toBe('0.13');
  });

  it('rounds 0.124 down to 0.12', () => {
    expect(roundHalfUp(new Decimal('0.124'), 2).toFixed(2)).toBe('0.12');
  });

  it('returns a Decimal instance', () => {
    const result = roundHalfUp(new Decimal('1.005'), 2);
    expect(result).toBeInstanceOf(Decimal);
  });

  it('rounds 2.5 up to 3 at 0 decimal places', () => {
    expect(roundHalfUp(new Decimal('2.5'), 0).toFixed(0)).toBe('3');
  });
});

describe('computeTotals — single line 19% VAT', () => {
  const result = computeTotals([
    {
      unitPrice: new Decimal('1100.00'),
      quantity: new Decimal('1'),
      vatRatePercent: new Decimal('19'),
    },
  ]);

  it('lineTotal is 1100.00', () => {
    expect(result.lineTotal.toFixed(2)).toBe('1100.00');
  });

  it('taxBasisTotal is 1100.00', () => {
    expect(result.taxBasisTotal.toFixed(2)).toBe('1100.00');
  });

  it('taxTotal is 209.00', () => {
    expect(result.taxTotal.toFixed(2)).toBe('209.00');
  });

  it('grandTotal is 1309.00', () => {
    expect(result.grandTotal.toFixed(2)).toBe('1309.00');
  });

  it('dueAmount is 1309.00', () => {
    expect(result.dueAmount.toFixed(2)).toBe('1309.00');
  });
});

describe('computeTotals — single line 0% VAT (AE/reverse-charge)', () => {
  const result = computeTotals([
    {
      unitPrice: new Decimal('1100.00'),
      quantity: new Decimal('1'),
      vatRatePercent: new Decimal('0'),
    },
  ]);

  it('taxTotal is 0.00', () => {
    expect(result.taxTotal.toFixed(2)).toBe('0.00');
  });

  it('grandTotal is 1100.00', () => {
    expect(result.grandTotal.toFixed(2)).toBe('1100.00');
  });

  it('dueAmount is 1100.00', () => {
    expect(result.dueAmount.toFixed(2)).toBe('1100.00');
  });
});

describe('computeTotals — two lines with different VAT rates (BR-CO-14 coherence)', () => {
  // Line 1: 1000.00 × 19% = 190.00 tax
  // Line 2: 500.00 × 7% = 35.00 tax
  // taxBasisTotal = 1500.00, taxTotal = 225.00, grandTotal = 1725.00
  const lines = [
    {
      unitPrice: new Decimal('1000.00'),
      quantity: new Decimal('1'),
      vatRatePercent: new Decimal('19'),
    },
    {
      unitPrice: new Decimal('500.00'),
      quantity: new Decimal('1'),
      vatRatePercent: new Decimal('7'),
    },
  ];
  const result = computeTotals(lines);

  it('lineTotal is 1500.00', () => {
    expect(result.lineTotal.toFixed(2)).toBe('1500.00');
  });

  it('taxBasisTotal is 1500.00', () => {
    expect(result.taxBasisTotal.toFixed(2)).toBe('1500.00');
  });

  it('taxTotal is 225.00 (190.00 + 35.00)', () => {
    expect(result.taxTotal.toFixed(2)).toBe('225.00');
  });

  it('grandTotal is 1725.00', () => {
    expect(result.grandTotal.toFixed(2)).toBe('1725.00');
  });

  // BR-CO-14/15 coherence: taxTotal must equal sum of individually computed per-group taxes
  it('BR-CO-14: taxTotal equals sum of individually rounded per-group taxes', () => {
    const tax19 = roundHalfUp(new Decimal('1000.00').mul('19').div('100'), 2);
    const tax7 = roundHalfUp(new Decimal('500.00').mul('7').div('100'), 2);
    const sumOfGroupTaxes = tax19.plus(tax7);
    expect(result.taxTotal.toFixed(2)).toBe(sumOfGroupTaxes.toFixed(2));
  });
});

describe('computeTotals — document-level allowances and charges', () => {
  it('allowance reduces taxBasisTotal and grandTotal', () => {
    const result = computeTotals(
      [
        {
          unitPrice: new Decimal('1000.00'),
          quantity: new Decimal('1'),
          vatRatePercent: new Decimal('19'),
        },
      ],
      [{ amount: new Decimal('100.00') }], // 100 EUR allowance
    );
    // lineTotal = 1000, taxBasis = 1000 - 100 = 900, tax = 171.00, grand = 1071.00
    expect(result.taxBasisTotal.toFixed(2)).toBe('900.00');
    expect(result.taxTotal.toFixed(2)).toBe('171.00');
    expect(result.grandTotal.toFixed(2)).toBe('1071.00');
  });

  it('charge increases taxBasisTotal and grandTotal', () => {
    const result = computeTotals(
      [
        {
          unitPrice: new Decimal('1000.00'),
          quantity: new Decimal('1'),
          vatRatePercent: new Decimal('19'),
        },
      ],
      [], // no allowances
      [{ amount: new Decimal('50.00') }], // 50 EUR charge
    );
    // lineTotal = 1000, taxBasis = 1000 + 50 = 1050, tax = 199.50, grand = 1249.50
    expect(result.taxBasisTotal.toFixed(2)).toBe('1050.00');
    expect(result.taxTotal.toFixed(2)).toBe('199.50');
    expect(result.grandTotal.toFixed(2)).toBe('1249.50');
  });
});
