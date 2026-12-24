import { Decimal } from 'decimal.js';
import type { TaxCategoryCode } from './tax.js';

/**
 * Shared base for document-level allowances and charges (BG-20, BG-21).
 */
interface AllowanceChargeBase {
  /** Actual amount of the allowance or charge */
  amount: Decimal;
  /** If true, amount is a percentage of baseAmount */
  isPercent?: boolean;
  /** Base amount for percentage calculation */
  baseAmount?: Decimal;
  /** Free-text reason */
  reason?: string;
  /** UNCL 5189 (allowance) or UNCL 7161 (charge) reason code */
  reasonCode?: string;
  /** VAT category code applicable to this allowance/charge */
  taxCategoryCode?: TaxCategoryCode;
  /** VAT rate percent applicable to this allowance/charge */
  taxRatePercent?: Decimal;
}

/**
 * Document-level allowance (BG-20) — reduces the invoice total.
 */
export interface Allowance extends AllowanceChargeBase {
  readonly _type?: 'Allowance';
}

/**
 * Document-level charge (BG-21) — increases the invoice total.
 */
export interface Charge extends AllowanceChargeBase {
  readonly _type?: 'Charge';
}
