/**
 * Adapter that generates e-invoices from a flat request payload.
 *
 * Mapping guarantees:
 *  - vatCategory "S" → TaxCategoryCode.S; "AE" → TaxCategoryCode.AE (0 %).
 *  - Totals are ALWAYS auto-computed — never taken from the payload.
 *  - paymentTermsText is honoured.
 *  - ciiXml  = requested profile (default EN16931).
 *  - xrechnungXml = always XRECHNUNG profile.
 *  - embedCiiXmlIntoPdf defaults: filename "ZUGFeRD-invoice.xml",
 *    producer "zugferd-ts", creator "zugferd-ts".
 */

import { Decimal } from 'decimal.js';
import { serializeToXml } from '../serializer/cii.js';
import { embedXml } from '../pdf/embedder.js';
import {
  ZugferdProfile,
  InvoiceType,
} from '../model/invoice.js';
import type { Invoice } from '../model/invoice.js';
import type { TradeParty } from '../model/party.js';
import { TaxCategoryCode } from '../model/tax.js';
import type { TaxBreakdown } from '../model/tax.js';
import type { Item } from '../model/item.js';
import { computeTotals } from '../utils/money.js';

// ─── Contract DTO types ───────────────────────────────────────────────────────
// `string` types are deliberately wide so callers need no cast.

export type EinvoiceSellerBuyer = {
  name: string;
  vatId?: string;
  street: string;
  zip: string;
  city: string;
  country: string;
  iban?: string;
  bic?: string;
};

export type EinvoiceLine = {
  name: string;
  quantity: string;       // numeric string, e.g. "1"
  unitCode: string;       // UN/ECE rec 20, e.g. "C62" = piece
  unitPriceNet: string;   // decimal string, e.g. "1100.00"
  vatPercent: string;     // decimal string, e.g. "19"
  vatCategory: string;    // "S" (standard) | "AE" (reverse charge)
};

export type EinvoiceGenerateRequest = {
  profile: string;               // "EN16931" | "XRechnung" | "MINIMUM" | …
  invoiceNumber: string;
  issueDate: string;             // ISO 8601 date "YYYY-MM-DD"
  currency: string;              // ISO 4217, e.g. "EUR"
  seller: EinvoiceSellerBuyer;
  buyer: EinvoiceSellerBuyer;
  lines: EinvoiceLine[];
  paymentTermsText?: string;
};

export type EinvoiceGenerateResponse = {
  ciiXml: string;
  xrechnungXml: string;
};

/** Returned by embedCiiXmlIntoPdf-compatible helpers that deal in base64. */
export type EinvoiceEmbedResponse = {
  zugferdPdfBase64: string;
};

// ─── Profile string → ZugferdProfile ─────────────────────────────────────────

const PROFILE_MAP: Record<string, ZugferdProfile> = {
  MINIMUM: ZugferdProfile.MINIMUM,
  BASICWL: ZugferdProfile.BASICWL,
  BASIC: ZugferdProfile.BASIC,
  EN16931: ZugferdProfile.EN16931,
  EXTENDED: ZugferdProfile.EXTENDED,
  XRECHNUNG: ZugferdProfile.XRECHNUNG,
  XRechnung: ZugferdProfile.XRECHNUNG,
};

function resolveProfile(profileStr: string): ZugferdProfile {
  return PROFILE_MAP[profileStr] ?? ZugferdProfile.EN16931;
}

// ─── vatCategory string → TaxCategoryCode ────────────────────────────────────

function resolveVatCategory(cat: string): TaxCategoryCode {
  if (cat === 'AE') return TaxCategoryCode.AE;
  if (cat === 'S') return TaxCategoryCode.S;
  // fall-through: unknown category treated as standard
  return TaxCategoryCode.S;
}

// ─── Mapping helpers ──────────────────────────────────────────────────────────

function mapParty(p: EinvoiceSellerBuyer): TradeParty {
  const party: TradeParty = {
    name: p.name,
    address: {
      street: p.street,
      zip: p.zip,
      city: p.city,
      countryCode: p.country,
    },
    ...(p.vatId ? { vatId: p.vatId } : {}),
  };

  if (p.iban) {
    party.bankDetails = {
      iban: p.iban,
      ...(p.bic ? { bic: p.bic } : {}),
    };
  }

  return party;
}

function mapLines(lines: EinvoiceLine[]): Item[] {
  return lines.map((l, idx) => {
    const vatCat = resolveVatCategory(l.vatCategory);
    // AE → 0 %; otherwise use the provided vatPercent
    const vatRate =
      vatCat === TaxCategoryCode.AE
        ? new Decimal('0')
        : new Decimal(l.vatPercent);

    return {
      id: String(idx + 1),
      product: {
        name: l.name,
        unitCode: l.unitCode,
        vatCategoryCode: vatCat,
        vatRatePercent: vatRate,
      },
      quantity: new Decimal(l.quantity),
      unitPrice: new Decimal(l.unitPriceNet),
    } satisfies Item;
  });
}

/**
 * Derive TaxBreakdown[] from mapped lines.
 *
 * Groups by (categoryCode, ratePercent); uses computeTotals logic for per-group
 * basis and calculated amounts so header-level breakdown matches line math exactly.
 */
function buildTaxBreakdowns(
  items: Item[],
): TaxBreakdown[] {
  // Group lines by (categoryCode, ratePercent) key
  const groups = new Map<
    string,
    { cat: TaxCategoryCode; rate: Decimal; basis: Decimal }
  >();

  for (const item of items) {
    const { vatCategoryCode: cat, vatRatePercent: rate } = item.product;
    const key = `${cat}:${rate.toFixed(4)}`;
    const lineNet = item.unitPrice.mul(item.quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const existing = groups.get(key);
    if (existing) {
      existing.basis = existing.basis.plus(lineNet);
    } else {
      groups.set(key, { cat, rate, basis: lineNet });
    }
  }

  const breakdowns: TaxBreakdown[] = [];
  for (const { cat, rate, basis } of groups.values()) {
    const calculatedAmount = basis
      .mul(rate)
      .div('100')
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    const td: TaxBreakdown = {
      categoryCode: cat,
      ratePercent: rate,
      basisAmount: basis,
      calculatedAmount,
    };

    if (cat === TaxCategoryCode.AE) {
      td.exemptionReason = 'Reverse Charge';
    }

    breakdowns.push(td);
  }

  return breakdowns;
}

// ─── Core mapping: EinvoiceGenerateRequest → Invoice ─────────────────────────

function buildInvoice(payload: EinvoiceGenerateRequest): Invoice {
  const seller = mapParty(payload.seller);
  const buyer = mapParty(payload.buyer);
  const lines = mapLines(payload.lines);
  const taxBreakdowns = buildTaxBreakdowns(lines);

  // Payment means: credit transfer (30) with seller IBAN/BIC
  const sellerIban = payload.seller.iban;
  const sellerBic = payload.seller.bic;

  const invoice: Invoice = {
    header: {
      id: payload.invoiceNumber,
      typeCode: InvoiceType.INVOICE,
      issueDate: new Date(payload.issueDate),
      currency: payload.currency,
    },
    seller,
    buyer,
    lines,
    taxBreakdowns,
    ...(sellerIban
      ? {
          paymentMeans: {
            typeCode: '30',
            payeeIban: sellerIban,
            ...(sellerBic ? { payeeBic: sellerBic } : {}),
          },
        }
      : {}),
    ...(payload.paymentTermsText
      ? {
          paymentTerms: {
            description: payload.paymentTermsText,
          },
        }
      : {}),
  };

  return invoice;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generate CII XML in the requested profile (default EN16931) AND in XRechnung.
 *
 * Synchronous — serializeToXml is synchronous; no I/O involved.
 * Totals are auto-computed from line items (T-02-03); input totals are ignored.
 *
 * vatCategory "AE" maps to reverse-charge (0 %, exemptionReason "Reverse Charge").
 * paymentTermsText is honoured.
 */
export function generateEinvoice(
  payload: EinvoiceGenerateRequest,
): EinvoiceGenerateResponse {
  const profile = resolveProfile(payload.profile);
  const invoice = buildInvoice(payload);

  const ciiXml = serializeToXml(invoice, profile);
  const xrechnungXml = serializeToXml(invoice, ZugferdProfile.XRECHNUNG);

  return { ciiXml, xrechnungXml };
}

/**
 * Embed a CII XML string into a PDF, applying the ZUGFeRD PDF/A-3b overlay.
 *
 * Defaults:
 *  - filename: "ZUGFeRD-invoice.xml"
 *  - producer: "zugferd-ts"
 *  - creator:  "zugferd-ts"
 */
export async function embedCiiXmlIntoPdf(
  pdfBytes: Uint8Array,
  ciiXml: string,
  opts?: {
    producer?: string;
    creator?: string;
    filename?: string;
  },
): Promise<Uint8Array> {
  return embedXml(pdfBytes, ciiXml, {
    filename: opts?.filename ?? 'ZUGFeRD-invoice.xml',
    producer: opts?.producer ?? 'zugferd-ts',
    creator: opts?.creator ?? 'zugferd-ts',
    profile: ZugferdProfile.EN16931,
  });
}

// Re-export computeTotals for callers that want to preview totals
export { computeTotals };
