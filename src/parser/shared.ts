/**
 * Shared primitives for the CII parser.
 *
 * The parser inverts the serializer in `src/serializer/cii-sections.ts`. One
 * `parseCiiXml` call parses the XML string into a plain JS tree (via
 * {@link CII_PARSER}), then independent section parsers under
 * `src/parser/sections/` traverse their subtree and return their model slice.
 *
 * Parser config decisions:
 * - `removeNSPrefix: true` — match by local name (rsm/ram/udt prefixes stripped).
 * - `attributeNamePrefix: '@_'` — attributes exposed as `@_name` keys.
 * - `parseTagValue: false` / `parseAttributeValue: false` — keep raw strings
 *   (decimals go through decimal.js, never float).
 * - `isArray` only for the three genuinely-repeatable elements.
 * - NO `preserveOrder` — the serializer re-imposes canonical order on emit.
 */
import { XMLParser } from 'fast-xml-parser';
import { Decimal } from 'decimal.js';

/** Tags that may legitimately repeat — forced to arrays so single-element cases don't collapse. */
const ARRAY_TAGS = new Set<string>([
  'IncludedSupplyChainTradeLineItem',
  'ApplicableTradeTax',
  'SpecifiedTradeAllowanceCharge',
]);

/** Configured singleton parser. XML string → plain JS tree (local-name keyed). */
export const CII_PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (tagName: string) => ARRAY_TAGS.has(tagName),
});

/** Loose alias for an untyped CII subtree node. Section parsers narrow as they read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CiiNode = any;

/**
 * Read the text content of an element node.
 * - Bare text element (`<ram:ID>X</ram:ID>`) parses to the string `"X"`.
 * - Element with attributes (`<ram:X unitCode="C62">5</ram:X>`) parses to
 *   `{ '#text': '5', '@_unitCode': 'C62' }` — text lives under `#text`.
 * - Empty element (`<ram:X/>`) parses to `""`.
 * Returns `undefined` for absent nodes and empty strings so optional model
 * fields stay `undefined` (round-trip fidelity).
 */
export function getText(node: CiiNode): string | undefined {
  if (node === undefined || node === null) return undefined;
  if (typeof node === 'string') return node.length > 0 ? node : undefined;
  if (typeof node === 'object') {
    const t = node['#text'];
    if (t === undefined || t === null) return undefined;
    const s = String(t);
    return s.length > 0 ? s : undefined;
  }
  const s = String(node);
  return s.length > 0 ? s : undefined;
}

/** Read an attribute value (`@_`-prefixed) from an element node. */
export function getAttr(node: CiiNode, name: string): string | undefined {
  if (node === undefined || node === null || typeof node !== 'object') return undefined;
  const v = node[`@_${name}`];
  if (v === undefined || v === null) return undefined;
  const s = String(v);
  return s.length > 0 ? s : undefined;
}

/**
 * Parse an amount element's text into a Decimal, preserving the raw string
 * (`new Decimal('1100.00')`, never `parseFloat`). Returns `undefined` if absent.
 */
export function parseDecimal(node: CiiNode): Decimal | undefined {
  const raw = getText(node);
  if (raw === undefined) return undefined;
  return new Decimal(raw);
}

/**
 * Parse a CII date wrapper into a UTC `Date`.
 * Input is the element containing `DateTimeString` (e.g. `IssueDateTime`,
 * `ActualDeliverySupplyChainEvent/OccurrenceDateTime`), shaped
 * `{ DateTimeString: { '#text': 'YYYYMMDD', '@_format': '102' } }`.
 * Uses `Date.UTC` to avoid the local-timezone off-by-one (pitfall 4).
 * Returns `undefined` if the wrapper or string is absent.
 */
export function parseCiiDate(wrapper: CiiNode): Date | undefined {
  if (wrapper === undefined || wrapper === null || typeof wrapper !== 'object') {
    return undefined;
  }
  const dts = wrapper.DateTimeString;
  const fmt = getAttr(dts, 'format');
  if (fmt !== undefined && fmt !== '102') {
    throw new Error(
      `parseCiiDate: unsupported date format "${fmt}" (only "102" / YYYYMMDD is supported)`,
    );
  }
  const raw = getText(dts);
  if (raw === undefined) return undefined;
  if (!/^\d{8}$/.test(raw)) {
    throw new Error(`parseCiiDate: malformed date string "${raw}" — expected YYYYMMDD`);
  }
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(4, 6));
  const day = Number(raw.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`parseCiiDate: out-of-range date "${raw}"`);
  }
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Coerce a possibly-absent / single / array value into an array.
 * `isArray` already forces the three repeatable tags, but other optional
 * collections (e.g. nested sub-line items) benefit from defensive coercion.
 */
export function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

// ---------------------------------------------------------------------------
// UBL 2.1 parsing (XRechnung UBL)
// ---------------------------------------------------------------------------

/**
 * UBL tags that may legitimately repeat — forced to arrays so single-element
 * cases don't collapse. `PartyTaxScheme` repeats for the seller (VAT + tax
 * scheme / Steuernummer), so it is included (Pitfall 8).
 */
const UBL_ARRAY_TAGS = new Set<string>([
  'InvoiceLine',
  'CreditNoteLine',
  'TaxSubtotal',
  'AllowanceCharge',
  'PartyTaxScheme',
]);

/**
 * Configured UBL parser. Strips `cac:`/`cbc:` prefixes via `removeNSPrefix`
 * (local-name matching) and keeps raw string values (decimals → decimal.js).
 */
export const UBL_PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (tagName: string) => UBL_ARRAY_TAGS.has(tagName),
});

/**
 * Parse a UBL date element into a UTC `Date`. UBL uses ISO `YYYY-MM-DD`
 * (`cbc:IssueDate`), distinct from CII's `102`/`YYYYMMDD` — do NOT route
 * through {@link parseCiiDate}. Throws on a malformed string; returns
 * `undefined` for an absent node.
 */
export function parseUblDate(node: CiiNode): Date | undefined {
  const raw = getText(node);
  if (raw === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new Error(`parseUblDate: malformed date "${raw}" — expected YYYY-MM-DD`);
  }
  const [y, m, d] = raw.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    throw new Error(`parseUblDate: out-of-range date "${raw}"`);
  }
  return new Date(Date.UTC(y, m - 1, d));
}
