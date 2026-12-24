import { Decimal } from 'decimal.js';

// ---------------------------------------------------------------------------
// Primitive helpers
// ---------------------------------------------------------------------------

/**
 * Formats a Decimal value as a fixed-point string with dot separator.
 *
 * Rules:
 * - Always uses '.' as decimal separator (never ',').
 * - Rounds HALF_UP to `decimalPlaces`.
 * - Zero-pads to exactly `decimalPlaces` fractional digits.
 *
 * @example
 * toDecimalString(new Decimal('119.005'), 2) // => '119.01'
 * toDecimalString(new Decimal('119.004'), 2) // => '119.00'
 */
export function toDecimalString(value: Decimal, decimalPlaces: number): string {
  return value.toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP).toFixed(decimalPlaces);
}

/**
 * Rounds a Decimal value HALF_UP to `decimalPlaces`, returning a new Decimal.
 * Used by computeTotals at each rounding boundary per EN16931 BR-CO-* rules.
 */
export function roundHalfUp(value: Decimal, decimalPlaces: number): Decimal {
  return value.toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}

// ---------------------------------------------------------------------------
// Totals engine
// ---------------------------------------------------------------------------

/**
 * Minimal input shape for each invoice line consumed by computeTotals.
 * Mirrors the fields of Item that are needed for arithmetic — callers pass
 * Item[] directly since Item satisfies this interface.
 */
export interface LineInput {
  unitPrice: Decimal;
  quantity: Decimal;
  vatRatePercent: Decimal;
  allowances?: { amount: Decimal }[];
  charges?: { amount: Decimal }[];
}

/** Computed monetary totals for an invoice (all values in invoice currency). */
export interface Totals {
  /** BT-106 Sum of all line net amounts */
  lineTotal: Decimal;
  /** BT-109 Tax basis total (lineTotal − docAllowances + docCharges) */
  taxBasisTotal: Decimal;
  /** BT-110 Total VAT amount */
  taxTotal: Decimal;
  /** BT-112 Invoice total with VAT */
  grandTotal: Decimal;
  /** BT-115 Amount due for payment */
  dueAmount: Decimal;
}

/**
 * Computes invoice monetary totals from line items.
 *
 * Algorithm (matches EN16931 BR-CO-10 / BR-CO-14 / BR-CO-15):
 * 1. Per line: lineNet = roundHalfUp(unitPrice × quantity, 2).
 *    Apply line-level allowances (subtract) and charges (add), each rounded individually.
 * 2. lineTotal = Σ lineNets.
 * 3. taxBasisTotal = lineTotal − Σ(docAllowances) + Σ(docCharges).
 * 4. Group lines by vatRatePercent. For each group:
 *    groupTax = roundHalfUp(groupBasis × rate / 100, 2).
 *    taxTotal = Σ(groupTaxes).
 * 5. grandTotal = roundHalfUp(taxBasisTotal + taxTotal, 2).
 * 6. dueAmount = grandTotal (no prepaid amount).
 *
 * NOTE: totals are ALWAYS computed here — callers must never pass pre-computed
 * totals. This matches Mustang's behaviour (T-02-03 accepted threat).
 *
 * @param lines         Invoice line items.
 * @param docAllowances Document-level allowances (reduce tax basis).
 * @param docCharges    Document-level charges (increase tax basis).
 */
export function computeTotals(
  lines: LineInput[],
  docAllowances: { amount: Decimal }[] = [],
  docCharges: { amount: Decimal }[] = [],
): Totals {
  // Step 1: per-line net amounts
  const lineNets: Decimal[] = lines.map((line) => {
    let net = roundHalfUp(line.unitPrice.mul(line.quantity), 2);
    for (const a of line.allowances ?? []) {
      net = net.minus(roundHalfUp(a.amount, 2));
    }
    for (const c of line.charges ?? []) {
      net = net.plus(roundHalfUp(c.amount, 2));
    }
    return net;
  });

  // Step 2: sum of line nets
  const lineTotal = lineNets.reduce((acc, n) => acc.plus(n), new Decimal('0'));

  // Step 3: tax basis
  const allowanceSum = docAllowances.reduce(
    (acc, a) => acc.plus(roundHalfUp(a.amount, 2)),
    new Decimal('0'),
  );
  const chargeSum = docCharges.reduce(
    (acc, c) => acc.plus(roundHalfUp(c.amount, 2)),
    new Decimal('0'),
  );
  const taxBasisTotal = lineTotal.minus(allowanceSum).plus(chargeSum);

  // Step 4: group by VAT rate, compute per-group tax, sum
  // Build a map: rateKey -> { groupBasis, rate }
  const rateGroups = new Map<string, { basis: Decimal; rate: Decimal }>();

  // When document-level allowances/charges exist we distribute them proportionally
  // among rate groups by contribution. With a single rate (typical) we assign
  // the full taxBasisTotal to the dominant rate group approach:
  // Use each line's net to accumulate per-rate basis from lines, then
  // scale each rate group's basis to taxBasisTotal pro-rata.
  for (let i = 0; i < lines.length; i++) {
    const rate = lines[i].vatRatePercent;
    const rateKey = rate.toFixed(4);
    const existing = rateGroups.get(rateKey);
    if (existing) {
      existing.basis = existing.basis.plus(lineNets[i]);
    } else {
      rateGroups.set(rateKey, { basis: lineNets[i], rate });
    }
  }

  // Scale per-rate basis proportionally to taxBasisTotal (handles doc allowances/charges)
  // If lineTotal is 0, skip scaling to avoid division by zero.
  if (!lineTotal.isZero()) {
    for (const [, group] of rateGroups) {
      group.basis = roundHalfUp(
        group.basis.mul(taxBasisTotal).div(lineTotal),
        2,
      );
    }
  }

  // Compute tax per group and sum
  let taxTotal = new Decimal('0');
  for (const [, group] of rateGroups) {
    const groupTax = roundHalfUp(group.basis.mul(group.rate).div('100'), 2);
    taxTotal = taxTotal.plus(groupTax);
  }

  // Step 5 & 6
  const grandTotal = roundHalfUp(taxBasisTotal.plus(taxTotal), 2);
  const dueAmount = grandTotal;

  return { lineTotal, taxBasisTotal, taxTotal, grandTotal, dueAmount };
}
