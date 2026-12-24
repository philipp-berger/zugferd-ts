/**
 * Settlement section parser — inverts `buildPaymentMeans`, `buildTaxBreakdown`,
 * `buildDocumentAllowanceCharge`, and `buildMonetarySummation` from cii-sections.ts.
 *
 * Takes the `ApplicableHeaderTradeSettlement` node and returns a structured
 * result carrying all settlement data needed to assemble the final Invoice.
 *
 * The `parsedTotals` field preserves raw monetary summation values from XML so
 * the orchestrating parser can use them for MINIMUM/BASICWL profiles (which omit
 * line items — totals cannot be recomputed via computeTotals).
 */
import { Decimal } from 'decimal.js';
import type { TaxBreakdown } from '../../model/tax.js';
import { TaxCategoryCode } from '../../model/tax.js';
import type { Allowance, Charge } from '../../model/allowance.js';
import type { PaymentMeans } from '../../model/payment.js';
import type { PaymentTerms } from '../../model/payment.js';
import { type CiiNode, getText, parseDecimal, parseCiiDate, asArray } from '../shared.js';

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

/**
 * Monetary summation read directly from the XML.
 * Used for profiles without line items (MINIMUM, BASICWL) where
 * computeTotals([]) would produce zeros.
 */
export interface ParsedTotals {
  grandTotal: Decimal;
  dueAmount: Decimal;
  /** Only present for non-MINIMUM profiles */
  lineTotal?: Decimal;
  /** Only present for non-MINIMUM profiles */
  taxBasisTotal?: Decimal;
  /** Only present for non-MINIMUM profiles */
  taxTotal?: Decimal;
}

/** All settlement fields extracted from ApplicableHeaderTradeSettlement. */
export interface SettlementResult {
  paymentMeans?: PaymentMeans;
  paymentTerms?: PaymentTerms;
  taxBreakdowns: TaxBreakdown[];
  allowances: Allowance[];
  charges: Charge[];
  /**
   * Parsed monetary summation, when the XML contained one.
   * NOTE: intentionally NOT consumed by parseCiiXml — the
   * serializer recomputes totals from line items, and the Invoice model has no
   * totals field. Preserved here for validation tooling that needs the
   * XML-stated totals directly (e.g. MINIMUM/BASICWL, which omit line items).
   */
  parsedTotals?: ParsedTotals;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parse all settlement data from the `ApplicableHeaderTradeSettlement` node.
 *
 * @param settlement  `trx.ApplicableHeaderTradeSettlement` (may be absent for
 *                    malformed documents — returns empty result in that case).
 */
export function parseSettlement(settlement: CiiNode): SettlementResult {
  const result: SettlementResult = {
    taxBreakdowns: [],
    allowances: [],
    charges: [],
  };

  if (!settlement || typeof settlement !== 'object') return result;

  // ---- Payment means ---------------------------------------------------
  const pmNode = settlement.SpecifiedTradeSettlementPaymentMeans;
  if (pmNode && typeof pmNode === 'object') {
    const typeCode = getText(pmNode.TypeCode) ?? '';
    const paymentMeans: PaymentMeans = { typeCode };
    const payeeIban = getText(pmNode.PayeePartyCreditorFinancialAccount?.IBANID);
    if (payeeIban !== undefined) paymentMeans.payeeIban = payeeIban;
    const payeeBic = getText(pmNode.PayeeSpecifiedCreditorFinancialInstitution?.BICID);
    if (payeeBic !== undefined) paymentMeans.payeeBic = payeeBic;
    result.paymentMeans = paymentMeans;
  }

  // ---- Payment terms ---------------------------------------------------
  const ptNode = settlement.SpecifiedTradePaymentTerms;
  if (ptNode && typeof ptNode === 'object') {
    const ptDescription = getText(ptNode.Description);
    const ptDueDate = parseCiiDate(ptNode.DueDateDateTime);
    // Only create the object when at least one sub-field is present
    if (ptDescription !== undefined || ptDueDate !== undefined) {
      const paymentTerms: PaymentTerms = {};
      if (ptDescription !== undefined) paymentTerms.description = ptDescription;
      if (ptDueDate !== undefined) paymentTerms.dueDate = ptDueDate;
      result.paymentTerms = paymentTerms;
    }
  }

  // ---- Tax breakdowns (ApplicableTradeTax[]) ---------------------------
  // `isArray` in CII_PARSER forces this tag to always be an array.
  const taxNodes = asArray<CiiNode>(settlement.ApplicableTradeTax);
  result.taxBreakdowns = taxNodes.map((t) => {
    const calculatedAmount = parseDecimal(t.CalculatedAmount);
    const basisAmount = parseDecimal(t.BasisAmount);
    const ratePercent = parseDecimal(t.RateApplicablePercent);
    if (calculatedAmount === undefined) {
      throw new Error('ApplicableTradeTax: missing CalculatedAmount');
    }
    if (basisAmount === undefined) {
      throw new Error('ApplicableTradeTax: missing BasisAmount');
    }
    if (ratePercent === undefined) {
      throw new Error('ApplicableTradeTax: missing RateApplicablePercent');
    }
    const categoryCode = getText(t.CategoryCode);
    if (categoryCode === undefined) {
      throw new Error('ApplicableTradeTax: missing required CategoryCode');
    }
    const td: TaxBreakdown = {
      categoryCode: categoryCode as TaxCategoryCode,
      ratePercent,
      basisAmount,
      calculatedAmount,
    };
    const exemptionReason = getText(t.ExemptionReason);
    if (exemptionReason !== undefined) td.exemptionReason = exemptionReason;
    return td;
  });

  // ---- Document-level allowances / charges (SpecifiedTradeAllowanceCharge[]) --
  // `isArray` forces this tag to always be an array.
  const acNodes = asArray<CiiNode>(settlement.SpecifiedTradeAllowanceCharge);
  for (const ac of acNodes) {
    const isCharge = getText(ac.ChargeIndicator?.Indicator) === 'true';
    const amount = parseDecimal(ac.ActualAmount);
    if (amount === undefined) {
      throw new Error(
        'SpecifiedTradeAllowanceCharge: missing required ActualAmount',
      );
    }

    // isPercent is derived: CalculationPercent present AND baseAmount present
    const baseAmount = parseDecimal(ac.BasisAmount);
    const hasCalcPercent = getText(ac.CalculationPercent) !== undefined;
    const isPercent = baseAmount !== undefined && hasCalcPercent;

    // Optional metadata
    const reason = getText(ac.Reason);
    const reasonCode = getText(ac.ReasonCode);
    const catTax = ac.CategoryTradeTax;
    const taxCategoryCode =
      catTax ? (getText(catTax.CategoryCode) as TaxCategoryCode | undefined) : undefined;
    const taxRatePercent =
      catTax ? parseDecimal(catTax.RateApplicablePercent) : undefined;

    if (isCharge) {
      const entry: Charge = { amount };
      if (isPercent) entry.isPercent = true;
      if (baseAmount !== undefined) entry.baseAmount = baseAmount;
      if (reason !== undefined) entry.reason = reason;
      if (reasonCode !== undefined) entry.reasonCode = reasonCode;
      if (taxCategoryCode !== undefined) entry.taxCategoryCode = taxCategoryCode;
      if (taxRatePercent !== undefined) entry.taxRatePercent = taxRatePercent;
      result.charges.push(entry);
    } else {
      const entry: Allowance = { amount };
      if (isPercent) entry.isPercent = true;
      if (baseAmount !== undefined) entry.baseAmount = baseAmount;
      if (reason !== undefined) entry.reason = reason;
      if (reasonCode !== undefined) entry.reasonCode = reasonCode;
      if (taxCategoryCode !== undefined) entry.taxCategoryCode = taxCategoryCode;
      if (taxRatePercent !== undefined) entry.taxRatePercent = taxRatePercent;
      result.allowances.push(entry);
    }
  }

  // ---- Monetary summation ---------------------------------------------
  const sumNode = settlement.SpecifiedTradeSettlementHeaderMonetarySummation;
  if (sumNode && typeof sumNode === 'object') {
    const grandTotal = parseDecimal(sumNode.GrandTotalAmount);
    const dueAmount = parseDecimal(sumNode.DuePayableAmount);
    if (grandTotal !== undefined && dueAmount !== undefined) {
      const parsedTotals: ParsedTotals = { grandTotal, dueAmount };
      const lineTotal = parseDecimal(sumNode.LineTotalAmount);
      if (lineTotal !== undefined) parsedTotals.lineTotal = lineTotal;
      const taxBasisTotal = parseDecimal(sumNode.TaxBasisTotalAmount);
      if (taxBasisTotal !== undefined) parsedTotals.taxBasisTotal = taxBasisTotal;
      const taxTotal = parseDecimal(sumNode.TaxTotalAmount);
      if (taxTotal !== undefined) parsedTotals.taxTotal = taxTotal;
      result.parsedTotals = parsedTotals;
    }
  }

  return result;
}
