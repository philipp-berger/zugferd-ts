/**
 * Unit tests for src/parser/sections/lines.ts
 *
 * Strategy: parse the checked-in golden XML fixtures with CII_PARSER,
 * extract SupplyChainTradeTransaction, and assert the parsed Item[] matches
 * the known values from the golden seed invoices.
 *
 * Critical invariant (Pitfall 6): EXTENDED sub-lines must appear as
 * `item.subItems[]` on the parent line, NOT flattened into the top-level
 * array.  A dedicated test enforces this.
 */

import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { ZugferdProfile } from '../../../src/model/invoice.js';
import { TaxCategoryCode } from '../../../src/model/tax.js';
import { CII_PARSER, type CiiNode } from '../../../src/parser/shared.js';
import { parseLines } from '../../../src/parser/sections/lines.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function loadGolden(profile: string): string {
  return fs.readFileSync(
    path.join(__dirname, '../../golden', profile, 'invoice.xml'),
    'utf-8',
  );
}

function parseTrx(xml: string) {
  const doc = CII_PARSER.parse(xml) as Record<string, unknown>;
  const root = doc.CrossIndustryInvoice as Record<string, unknown>;
  return root.SupplyChainTradeTransaction as CiiNode;
}

// ---------------------------------------------------------------------------
// EN16931 golden — single line item, no sub-lines
// ---------------------------------------------------------------------------
describe('parseLines — EN16931 golden (single line)', () => {
  const trx = parseTrx(loadGolden('en16931'));
  const items = parseLines(trx, ZugferdProfile.EN16931);

  it('returns exactly one line item', () => {
    expect(items).toHaveLength(1);
  });

  it('parses line id', () => {
    expect(items[0].id).toBe('1');
  });

  it('parses product name', () => {
    expect(items[0].product.name).toBe('Service Fees');
  });

  it('parses unitCode attribute', () => {
    expect(items[0].product.unitCode).toBe('C62');
  });

  it('parses unitPrice as Decimal (raw string preserved)', () => {
    // '1100.00' → Decimal — must not be 1100 (number coercion, Pitfall 1)
    expect(items[0].unitPrice.toFixed(2)).toBe('1100.00');
  });

  it('parses quantity as Decimal', () => {
    expect(items[0].quantity.toFixed(4)).toBe('1.0000');
  });

  it('parses VAT category code', () => {
    expect(items[0].product.vatCategoryCode).toBe(TaxCategoryCode.AE);
  });

  it('parses VAT rate percent as Decimal', () => {
    expect(items[0].product.vatRatePercent.toFixed(2)).toBe('0.00');
  });

  it('has no subItems (EN16931 is not EXTENDED)', () => {
    expect(items[0].subItems).toBeUndefined();
  });

  it('has no description (not present in golden)', () => {
    expect(items[0].product.description).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// EXTENDED golden — line item with nested sub-line (Pitfall 6)
// ---------------------------------------------------------------------------
describe('parseLines — EXTENDED golden (sibling sub-line via ParentLineID)', () => {
  const trx = parseTrx(loadGolden('extended'));
  const items = parseLines(trx, ZugferdProfile.EXTENDED);

  it('returns exactly one TOP-LEVEL line item (sub-line re-attached, not standalone)', () => {
    // Sub-lines are sibling top-level lines linked via ParentLineID; parseLines
    // re-attaches them to their parent, so only parent lines remain top-level.
    expect(items).toHaveLength(1);
  });

  it('top-level line has correct id', () => {
    expect(items[0].id).toBe('1');
  });

  it('top-level line has correct product name', () => {
    expect(items[0].product.name).toBe('Service Fees');
  });

  it('top-level line has correct unitPrice', () => {
    expect(items[0].unitPrice.toFixed(2)).toBe('1100.00');
  });

  it('top-level line has exactly one sub-item', () => {
    expect(items[0].subItems).toHaveLength(1);
  });

  it('sub-item has correct id (from LineID of the sibling sub-line)', () => {
    expect(items[0].subItems![0].id).toBe('1.1');
  });

  it('sub-item has correct product name', () => {
    expect(items[0].subItems![0].product.name).toBe('Setup Fee');
  });

  it('sub-item has correct unitCode', () => {
    expect(items[0].subItems![0].product.unitCode).toBe('C62');
  });

  it('sub-item has correct unitPrice', () => {
    expect(items[0].subItems![0].unitPrice.toFixed(2)).toBe('200.00');
  });

  it('sub-item has correct quantity', () => {
    expect(items[0].subItems![0].quantity.toFixed(4)).toBe('1.0000');
  });

  it('sub-item has correct VAT category code', () => {
    expect(items[0].subItems![0].product.vatCategoryCode).toBe(TaxCategoryCode.AE);
  });

  it('sub-item has correct VAT rate percent', () => {
    expect(items[0].subItems![0].product.vatRatePercent.toFixed(2)).toBe('0.00');
  });
});

// ---------------------------------------------------------------------------
// Profile-gate: ParentLineID grouping only runs for EXTENDED
// ---------------------------------------------------------------------------
describe('parseLines — EXTENDED XML parsed as EN16931 (no ParentLineID grouping)', () => {
  const trx = parseTrx(loadGolden('extended'));
  // Parse EXTENDED XML but tell the parser the profile is EN16931. EN16931 has
  // no sub-line concept, so the ParentLineID grouping is skipped and the
  // sibling sub-line surfaces as a second top-level line.
  const items = parseLines(trx, ZugferdProfile.EN16931);

  it('returns both lines flat (parent + sibling sub-line)', () => {
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.id)).toEqual(['1', '1.1']);
  });

  it('does not populate subItems when profile is not EXTENDED', () => {
    expect(items[0].subItems).toBeUndefined();
    expect(items[1].subItems).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// MINIMUM / BASICWL — no line items in XML
// ---------------------------------------------------------------------------
describe('parseLines — MINIMUM/BASICWL (no line items)', () => {
  it('returns empty array for MINIMUM golden (no IncludedSupplyChainTradeLineItem)', () => {
    const trx = parseTrx(loadGolden('minimum'));
    const items = parseLines(trx, ZugferdProfile.MINIMUM);
    expect(items).toHaveLength(0);
  });

  it('returns empty array for BASICWL golden', () => {
    const trx = parseTrx(loadGolden('basicwl'));
    const items = parseLines(trx, ZugferdProfile.BASICWL);
    expect(items).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Error cases
// ---------------------------------------------------------------------------
describe('parseLines — error handling', () => {
  it('throws when LineID is missing', () => {
    const trx = {
      IncludedSupplyChainTradeLineItem: [
        { AssociatedDocumentLineDocument: {} }, // no LineID
      ],
    };
    expect(() => parseLines(trx, ZugferdProfile.EN16931)).toThrow('missing LineID');
  });

  it('throws when product Name is missing', () => {
    const trx = {
      IncludedSupplyChainTradeLineItem: [
        {
          AssociatedDocumentLineDocument: { LineID: '1' },
          SpecifiedTradeProduct: {},
        },
      ],
    };
    expect(() => parseLines(trx, ZugferdProfile.EN16931)).toThrow('missing product Name');
  });

  it('throws when ChargeAmount is missing', () => {
    const trx = {
      IncludedSupplyChainTradeLineItem: [
        {
          AssociatedDocumentLineDocument: { LineID: '1' },
          SpecifiedTradeProduct: { Name: 'Test' },
          SpecifiedLineTradeAgreement: { NetPriceProductTradePrice: {} },
        },
      ],
    };
    expect(() => parseLines(trx, ZugferdProfile.EN16931)).toThrow('missing ChargeAmount');
  });
});
