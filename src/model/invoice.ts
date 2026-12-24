import type { TradeParty } from './party.js';
import type { Item } from './item.js';
import type { TaxBreakdown } from './tax.js';
import type { Allowance, Charge } from './allowance.js';
import type { PaymentMeans, PaymentTerms } from './payment.js';

/**
 * ZUGFeRD / Factur-X profile identifiers.
 * The string values are the canonical profile names used internally.
 * The corresponding GuidelineID URNs live in src/serializer/cii.ts (PROFILE_URNS).
 */
export enum ZugferdProfile {
  MINIMUM = 'MINIMUM',
  BASICWL = 'BASICWL',
  BASIC = 'BASIC',
  EN16931 = 'EN16931',
  EXTENDED = 'EXTENDED',
  /**
   * XRechnung CII CIUS (German public-sector mandate, B2G).
   * XML-only output — no PDF container.
   * Satisfies E-Rechnungs-Verordnung + KoSIT BR-DE-* rules.
   */
  XRECHNUNG = 'XRECHNUNG',
}

/**
 * Document type codes — UNTDID 1001.
 */
export enum InvoiceType {
  /** Standard commercial invoice */
  INVOICE = '380',
  /** Cancellation */
  CANCELLATION = '381',
  /** Correction invoice */
  CORRECTION = '384',
  /** Self-billed invoice (credit note) */
  CREDIT_NOTE = '389',
}

/**
 * ISO 4217 currency code — stored as string to avoid exhaustive enumeration.
 * Common values: "EUR", "USD", "GBP", "CHF".
 */
export type CurrencyCode = string;

/**
 * Invoice header fields (BT-1 through BT-13 and related).
 */
export interface InvoiceHeader {
  /** BT-1 Invoice number */
  id: string;
  /** BT-3 Document type code */
  typeCode: InvoiceType;
  /** BT-2 Invoice issue date */
  issueDate: Date;
  /** BT-9 Payment due date (can also be specified in PaymentTerms) */
  dueDate?: Date;
  /** BT-72 Actual delivery date / tax point date */
  deliveryDate?: Date;
  /** BT-5 Invoice currency code */
  currency: CurrencyCode;
  /** BT-6 VAT accounting currency (if different from invoice currency) */
  taxCurrency?: CurrencyCode;
  /** BT-10 Buyer reference (Leitweg-ID for XRechnung / public sector) */
  buyerReference?: string;
  /** BT-13 Purchase order reference */
  purchaseOrderRef?: string;
  /** BT-22 Invoice note */
  note?: string;
}

/**
 * Full EN16931 Invoice interface.
 * Model is spec-shaped and richer than EinvoiceGenerateRequest —
 * the adapter transforms that DTO into this type.
 */
export interface Invoice {
  /** Invoice header / document metadata */
  header: InvoiceHeader;
  /** BG-4 Seller / supplier trade party */
  seller: TradeParty;
  /** BG-7 Buyer / customer trade party */
  buyer: TradeParty;
  /** BG-25 Invoice line items (BASIC+ profiles) */
  lines: Item[];
  /** BG-23 VAT breakdown by category/rate */
  taxBreakdowns: TaxBreakdown[];
  /** BG-20 Document-level allowances */
  allowances?: Allowance[];
  /** BG-21 Document-level charges */
  charges?: Charge[];
  /** BG-16 Payment means */
  paymentMeans?: PaymentMeans;
  /** BT-20 / BT-9 Payment terms */
  paymentTerms?: PaymentTerms;
}
