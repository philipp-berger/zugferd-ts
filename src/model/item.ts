import { Decimal } from 'decimal.js';
import type { TaxCategoryCode } from './tax.js';

/**
 * Sub-line item for EXTENDED profile (BG-25 sub-level, new in CII D22B / ZUGFeRD 2.4).
 *
 * Sub-line items are display-only detail within EXTENDED — their amounts do NOT
 * independently drive totals. The parent line's unitPrice × quantity is the
 * authoritative total basis. (T-05-03)
 */
export interface SubLineItem {
  /** Sub-line identifier — serialized as ram:SubLineID */
  id: string;
  /** Product details for this sub-line */
  product: {
    /** BT-153 Item name */
    name: string;
    /** BT-130 Quantity unit code — UN/ECE Rec 20 */
    unitCode: string;
    /** BT-151 VAT category code */
    vatCategoryCode: TaxCategoryCode;
    /** BT-152 VAT rate percent */
    vatRatePercent: Decimal;
  };
  /** BT-129 Invoiced quantity */
  quantity: Decimal;
  /** BT-146 Net unit price */
  unitPrice: Decimal;
}

/**
 * Product / article information (BG-31).
 */
export interface Product {
  /** BT-153 Item name */
  name: string;
  /** BT-154 Item description */
  description?: string;
  /** BT-155 Seller-assigned item identifier */
  sellerAssignedId?: string;
  /** BT-156 Buyer-assigned item identifier */
  buyerAssignedId?: string;
  /** BT-130 Quantity unit code — UN/ECE Rec 20 (e.g. "C62" = piece, "HUR" = hour) */
  unitCode: string;
  /** BT-151 VAT category code for this item */
  vatCategoryCode: TaxCategoryCode;
  /** BT-152 VAT rate percent for this item */
  vatRatePercent: Decimal;
}

/**
 * Line-level allowance (BG-27).
 */
export interface LineAllowance {
  /** Allowance amount */
  amount: Decimal;
  /** Free-text reason */
  reason?: string;
  /** UNCL 5189 reason code */
  reasonCode?: string;
}

/**
 * Line-level charge (BG-28).
 */
export interface LineCharge {
  /** Charge amount */
  amount: Decimal;
  /** Free-text reason */
  reason?: string;
  /** UNCL 7161 reason code */
  reasonCode?: string;
}

/**
 * Invoice line item (BG-25).
 */
export interface Item {
  /** BT-126 Line identifier */
  id: string;
  /** BG-31 Product / article details */
  product: Product;
  /** BT-129 Invoiced quantity */
  quantity: Decimal;
  /** BT-146 Net unit price (after applying any item price discount — BT-147) */
  unitPrice: Decimal;
  /** BG-27 Line-level allowances */
  allowances?: LineAllowance[];
  /** BG-28 Line-level charges */
  charges?: LineCharge[];
  /** BT-127 Line note */
  note?: string;
  /**
   * Sub-line items (EXTENDED profile only — D22B §4).
   * Ignored by MINIMUM, BASICWL, BASIC, and EN16931 profiles.
   */
  subItems?: SubLineItem[];
}
