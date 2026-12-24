/**
 * Unit tests for src/parser/sections/settlement.ts
 *
 * Uses golden XML fixtures and synthetic snippets to verify:
 * - Payment means / terms extraction
 * - Tax breakdown parsing (ApplicableTradeTax[])
 * - Document-level allowances / charges (SpecifiedTradeAllowanceCharge[])
 * - Monetary summation (parsedTotals) — critical for MINIMUM/BASICWL round-trip
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { CII_PARSER } from '../../../src/parser/shared.js';
import { parseSettlement } from '../../../src/parser/sections/settlement.js';
import { TaxCategoryCode } from '../../../src/model/tax.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden');

function getSettlement(profile: string) {
  const xml = fs.readFileSync(path.join(GOLDEN_DIR, profile, 'invoice.xml'), 'utf-8');
  const cii = CII_PARSER.parse(xml).CrossIndustryInvoice;
  return cii.SupplyChainTradeTransaction.ApplicableHeaderTradeSettlement;
}

// ---------------------------------------------------------------------------
// MINIMUM — only GrandTotalAmount + DuePayableAmount, no paymentMeans
// ---------------------------------------------------------------------------

describe('parseSettlement — MINIMUM golden', () => {
  const result = parseSettlement(getSettlement('minimum'));

  it('returns no taxBreakdowns', () => {
    expect(result.taxBreakdowns).toHaveLength(0);
  });

  it('returns no allowances', () => {
    expect(result.allowances).toHaveLength(0);
  });

  it('returns no charges', () => {
    expect(result.charges).toHaveLength(0);
  });

  it('has no paymentMeans', () => {
    expect(result.paymentMeans).toBeUndefined();
  });

  it('has no paymentTerms', () => {
    expect(result.paymentTerms).toBeUndefined();
  });

  it('parses parsedTotals from SpecifiedTradeSettlementHeaderMonetarySummation', () => {
    expect(result.parsedTotals).toBeDefined();
    expect(result.parsedTotals?.grandTotal.toFixed(2)).toBe('1100.00');
    expect(result.parsedTotals?.dueAmount.toFixed(2)).toBe('1100.00');
  });

  it('parsedTotals has no lineTotal (MINIMUM omits it)', () => {
    expect(result.parsedTotals?.lineTotal).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// BASICWL — adds taxBreakdowns + paymentMeans + full summation
// ---------------------------------------------------------------------------

describe('parseSettlement — BASICWL golden', () => {
  const result = parseSettlement(getSettlement('basicwl'));

  it('parses one tax breakdown', () => {
    expect(result.taxBreakdowns).toHaveLength(1);
  });

  it('tax breakdown has correct categoryCode (AE = reverse charge)', () => {
    expect(result.taxBreakdowns[0].categoryCode).toBe(TaxCategoryCode.AE);
  });

  it('tax breakdown calculatedAmount is Decimal', () => {
    expect(result.taxBreakdowns[0].calculatedAmount).toBeInstanceOf(Decimal);
    expect(result.taxBreakdowns[0].calculatedAmount.toFixed(2)).toBe('0.00');
  });

  it('tax breakdown basisAmount', () => {
    expect(result.taxBreakdowns[0].basisAmount.toFixed(2)).toBe('1100.00');
  });

  it('tax breakdown ratePercent', () => {
    expect(result.taxBreakdowns[0].ratePercent.toFixed(2)).toBe('0.00');
  });

  it('tax breakdown exemptionReason', () => {
    expect(result.taxBreakdowns[0].exemptionReason).toBe('Reverse Charge');
  });

  it('parses paymentMeans typeCode', () => {
    expect(result.paymentMeans?.typeCode).toBe('30');
  });

  it('parses payeeIban', () => {
    expect(result.paymentMeans?.payeeIban).toBe('DE02120300000000202051');
  });

  it('has no payeeBic (BASICWL XSD forbids PayeeSpecifiedCreditorFinancialInstitution)', () => {
    expect(result.paymentMeans?.payeeBic).toBeUndefined();
  });

  it('parses parsedTotals with full set (lineTotal + taxBasisTotal + taxTotal)', () => {
    expect(result.parsedTotals?.lineTotal?.toFixed(2)).toBe('1100.00');
    expect(result.parsedTotals?.taxBasisTotal?.toFixed(2)).toBe('1100.00');
    expect(result.parsedTotals?.taxTotal?.toFixed(2)).toBe('0.00');
    expect(result.parsedTotals?.grandTotal.toFixed(2)).toBe('1100.00');
    expect(result.parsedTotals?.dueAmount.toFixed(2)).toBe('1100.00');
  });
});

// ---------------------------------------------------------------------------
// EN16931 — same as BASICWL seed in these golden files
// ---------------------------------------------------------------------------

describe('parseSettlement — EN16931 golden', () => {
  const result = parseSettlement(getSettlement('en16931'));

  it('parses one tax breakdown', () => {
    expect(result.taxBreakdowns).toHaveLength(1);
  });

  it('paymentMeans is present', () => {
    expect(result.paymentMeans).toBeDefined();
  });

  it('parsedTotals is present', () => {
    expect(result.parsedTotals).toBeDefined();
    expect(result.parsedTotals?.grandTotal).toBeInstanceOf(Decimal);
  });

  it('returns Decimal amounts (not JS numbers)', () => {
    expect(result.taxBreakdowns[0].basisAmount).toBeInstanceOf(Decimal);
    expect(result.taxBreakdowns[0].calculatedAmount).toBeInstanceOf(Decimal);
    expect(result.taxBreakdowns[0].ratePercent).toBeInstanceOf(Decimal);
  });
});

// ---------------------------------------------------------------------------
// Payment terms — synthetic XML
// ---------------------------------------------------------------------------

describe('parseSettlement — paymentTerms', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>X</ram:ID><ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20260101</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement/>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradePaymentTerms>
        <ram:Description>30 days net</ram:Description>
        <ram:DueDateDateTime>
          <udt:DateTimeString format="102">20260731</udt:DateTimeString>
        </ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:GrandTotalAmount>500.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>500.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const cii = CII_PARSER.parse(xml).CrossIndustryInvoice;
  const result = parseSettlement(cii.SupplyChainTradeTransaction.ApplicableHeaderTradeSettlement);

  it('extracts paymentTerms.description', () => {
    expect(result.paymentTerms?.description).toBe('30 days net');
  });

  it('parses paymentTerms.dueDate as UTC Date', () => {
    expect(result.paymentTerms?.dueDate).toBeInstanceOf(Date);
    expect(result.paymentTerms?.dueDate?.toISOString().slice(0, 10)).toBe('2026-07-31');
  });
});

// ---------------------------------------------------------------------------
// Allowances and charges — synthetic XML
// ---------------------------------------------------------------------------

describe('parseSettlement — allowances and charges', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>X</ram:ID><ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20260101</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement/>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeAllowanceCharge>
        <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>
        <ram:ActualAmount>50.00</ram:ActualAmount>
        <ram:Reason>Early payment discount</ram:Reason>
        <ram:CategoryTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
        </ram:CategoryTradeTax>
      </ram:SpecifiedTradeAllowanceCharge>
      <ram:SpecifiedTradeAllowanceCharge>
        <ram:ChargeIndicator><udt:Indicator>true</udt:Indicator></ram:ChargeIndicator>
        <ram:CalculationPercent>10.00</ram:CalculationPercent>
        <ram:BasisAmount>1000.00</ram:BasisAmount>
        <ram:ActualAmount>100.00</ram:ActualAmount>
        <ram:ReasonCode>FC</ram:ReasonCode>
        <ram:CategoryTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
        </ram:CategoryTradeTax>
      </ram:SpecifiedTradeAllowanceCharge>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1000.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>1050.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount>199.50</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1249.50</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1249.50</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const cii = CII_PARSER.parse(xml).CrossIndustryInvoice;
  const result = parseSettlement(cii.SupplyChainTradeTransaction.ApplicableHeaderTradeSettlement);

  it('parses one allowance', () => {
    expect(result.allowances).toHaveLength(1);
  });

  it('allowance amount is Decimal', () => {
    expect(result.allowances[0].amount).toBeInstanceOf(Decimal);
    expect(result.allowances[0].amount.toFixed(2)).toBe('50.00');
  });

  it('allowance reason', () => {
    expect(result.allowances[0].reason).toBe('Early payment discount');
  });

  it('allowance taxCategoryCode', () => {
    expect(result.allowances[0].taxCategoryCode).toBe(TaxCategoryCode.S);
  });

  it('allowance taxRatePercent', () => {
    expect(result.allowances[0].taxRatePercent?.toFixed(2)).toBe('19.00');
  });

  it('parses one charge', () => {
    expect(result.charges).toHaveLength(1);
  });

  it('charge amount', () => {
    expect(result.charges[0].amount.toFixed(2)).toBe('100.00');
  });

  it('charge isPercent derived from CalculationPercent + baseAmount', () => {
    expect(result.charges[0].isPercent).toBe(true);
  });

  it('charge baseAmount', () => {
    expect(result.charges[0].baseAmount?.toFixed(2)).toBe('1000.00');
  });

  it('charge reasonCode', () => {
    expect(result.charges[0].reasonCode).toBe('FC');
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe('parseSettlement — edge cases', () => {
  it('returns empty result for null input', () => {
    const result = parseSettlement(null);
    expect(result.taxBreakdowns).toHaveLength(0);
    expect(result.allowances).toHaveLength(0);
    expect(result.charges).toHaveLength(0);
    expect(result.paymentMeans).toBeUndefined();
    expect(result.parsedTotals).toBeUndefined();
  });

  it('returns empty result for undefined input', () => {
    const result = parseSettlement(undefined);
    expect(result.taxBreakdowns).toHaveLength(0);
  });

  it('amounts are Decimal instances (not JS floats)', () => {
    // Verify new Decimal('1100.00') preserves string form — not parseFloat coercion
    const result = parseSettlement(getSettlement('basicwl'));
    const basisAmount = result.taxBreakdowns[0].basisAmount;
    expect(basisAmount).toBeInstanceOf(Decimal);
    // '1100.00' as Decimal preserves 2 decimal places
    expect(basisAmount.toFixed(2)).toBe('1100.00');
  });
});
