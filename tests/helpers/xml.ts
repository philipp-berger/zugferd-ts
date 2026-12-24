/**
 * Shared XML test helpers.
 */

/**
 * Normalizes XML for comparison by trimming whitespace on each line and
 * removing empty lines. This lets golden-file comparisons tolerate differences
 * in pretty-print indentation without ignoring meaningful content differences.
 */
export function normalizeXml(s: string): string {
  return s
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/**
 * Removes the entire `SpecifiedTradeSettlementHeaderMonetarySummation` block
 * from a CII XML string. Used by round-trip tests for the lineless profiles
 * (MINIMUM, BASICWL): per the Q1 Option 2 decision, their totals are not
 * regenerable from line items, so the summation block is excluded from the
 * serialize→parse→serialize identical assertion. All other content must match.
 */
export function stripMonetarySummation(s: string): string {
  return s.replace(
    /\s*<ram:SpecifiedTradeSettlementHeaderMonetarySummation>[\s\S]*?<\/ram:SpecifiedTradeSettlementHeaderMonetarySummation>/g,
    '',
  );
}
