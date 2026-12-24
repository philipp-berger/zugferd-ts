import { Decimal } from 'decimal.js';

/**
 * EN16931 VAT category codes — UNCL 5305.
 * All seven codes required by the European semantic model.
 */
export enum TaxCategoryCode {
  /** Standard rate */
  S = 'S',
  /** Zero rated goods */
  Z = 'Z',
  /** Exempt from tax */
  E = 'E',
  /** Reverse charge (VAT is due by the buyer — 0% shown on invoice) */
  AE = 'AE',
  /** Intra-community supply */
  IC = 'IC',
  /** Free export item, tax not charged */
  G = 'G',
  /** Services outside scope of tax */
  O = 'O',
}

/**
 * VAT breakdown per rate/category (BG-23).
 * One entry per distinct (categoryCode, ratePercent) combination.
 */
export interface TaxBreakdown {
  /** BT-118 VAT category code */
  categoryCode: TaxCategoryCode;
  /** BT-119 VAT rate percentage (0 for AE/E/Z/G/O) */
  ratePercent: Decimal;
  /** BT-116 Tax basis amount — net amount subject to this VAT rate */
  basisAmount: Decimal;
  /** BT-117 Calculated VAT amount */
  calculatedAmount: Decimal;
  /** BT-120 Exemption reason text (required for E, AE) */
  exemptionReason?: string;
  /** BT-121 Exemption reason code (VATEX code list) */
  exemptionReasonCode?: string;
}
