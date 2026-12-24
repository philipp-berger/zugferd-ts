/**
 * CII section builder helpers used by cii.ts.
 *
 * Each builder accepts a parent xmlbuilder2 node and appends child elements to it.
 * All string values are passed through xmlbuilder2's .ele()/.txt() pipeline which
 * auto-escapes <, >, &, ", ' — no raw string interpolation (T-03-01).
 *
 * Namespace constants are re-exported from cii.ts — builders receive the parent
 * node which already carries namespace context from the root declaration.
 * To keep namespace declarations on the root only, builders use the same four
 * NS_* constants and the same prefixed element names.
 */

import type { XMLBuilder } from 'xmlbuilder2/lib/interfaces.js';
import type { TradeParty } from '../model/party.js';
import type { Item, SubLineItem } from '../model/item.js';
import type { TaxBreakdown } from '../model/tax.js';
import type { Allowance, Charge } from '../model/allowance.js';
import type { PaymentMeans } from '../model/payment.js';
import type { InvoiceHeader } from '../model/invoice.js';
import { ZugferdProfile } from '../model/invoice.js';
import type { Totals } from '../utils/money.js';
import { toDecimalString, roundHalfUp } from '../utils/money.js';
import { PROFILE_URNS } from './profile-urns.js';

// Re-use the same namespace URIs as cii.ts — must match exactly.
const NS_RSM = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const NS_RAM = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const NS_UDT = 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100';

// ---------------------------------------------------------------------------
// ExchangedDocumentContext
// ---------------------------------------------------------------------------

/**
 * Appends rsm:ExchangedDocumentContext with profile GuidelineID URN.
 */
export function buildExchangedDocumentContext(
  root: XMLBuilder,
  profile: ZugferdProfile,
): void {
  root
    .ele(NS_RSM, 'rsm:ExchangedDocumentContext')
    .ele(NS_RAM, 'ram:GuidelineSpecifiedDocumentContextParameter')
    .ele(NS_RAM, 'ram:ID')
    .txt(PROFILE_URNS[profile]);
}

// ---------------------------------------------------------------------------
// ExchangedDocument
// ---------------------------------------------------------------------------

/**
 * Appends rsm:ExchangedDocument with invoice header fields.
 */
export function buildExchangedDocument(root: XMLBuilder, header: InvoiceHeader): void {
  const doc = root.ele(NS_RSM, 'rsm:ExchangedDocument');
  doc.ele(NS_RAM, 'ram:ID').txt(header.id);
  doc.ele(NS_RAM, 'ram:TypeCode').txt(header.typeCode);

  // IssueDateTime — format 102 = YYYYMMDD
  const yyyymmdd = header.issueDate.toISOString().slice(0, 10).replace(/-/g, '');
  doc
    .ele(NS_RAM, 'ram:IssueDateTime')
    .ele(NS_UDT, 'udt:DateTimeString', { format: '102' })
    .txt(yyyymmdd);

  if (header.note) {
    doc.ele(NS_RAM, 'ram:IncludedNote').ele(NS_RAM, 'ram:Content').txt(header.note);
  }
}

// ---------------------------------------------------------------------------
// Trade Party
// ---------------------------------------------------------------------------

/**
 * Appends a trade party element (SellerTradeParty or BuyerTradeParty).
 *
 * @param parent      Parent element to append to (ApplicableHeaderTradeAgreement)
 * @param elementName Element name without namespace prefix — e.g. 'SellerTradeParty'
 * @param party       The trade party data
 */
export function buildTradeParty(
  parent: XMLBuilder,
  elementName: string,
  party: TradeParty,
  profile: ZugferdProfile,
): void {
  const p = parent.ele(NS_RAM, `ram:${elementName}`);

  p.ele(NS_RAM, 'ram:Name').txt(party.name);

  if (party.legalRegistrationId) {
    const legalOrg = p.ele(NS_RAM, 'ram:SpecifiedLegalOrganization');
    legalOrg
      .ele(NS_RAM, 'ram:ID', {
        schemeID: party.legalRegistrationScheme ?? '',
      })
      .txt(party.legalRegistrationId);
  }

  // DefinedTradeContact (BG-6/BG-9) — only EN16931, EXTENDED and XRECHNUNG
  // TradePartyType permit it. MINIMUM, BASIC and BASICWL omit the element from
  // their RAM XSD, so gate it via denylist (verified against Factur-X 1.08 XSDs).
  const contactAllowed =
    profile !== ZugferdProfile.MINIMUM &&
    profile !== ZugferdProfile.BASIC &&
    profile !== ZugferdProfile.BASICWL;
  if (party.contact && contactAllowed) {
    const contact = p.ele(NS_RAM, 'ram:DefinedTradeContact');
    if (party.contact.name) {
      contact.ele(NS_RAM, 'ram:PersonName').txt(party.contact.name);
    }
    if (party.contact.phone) {
      contact
        .ele(NS_RAM, 'ram:TelephoneUniversalCommunication')
        .ele(NS_RAM, 'ram:CompleteNumber')
        .txt(party.contact.phone);
    }
    if (party.contact.email) {
      contact
        .ele(NS_RAM, 'ram:EmailURIUniversalCommunication')
        .ele(NS_RAM, 'ram:URIID')
        .txt(party.contact.email);
    }
  }

  const addr = p.ele(NS_RAM, 'ram:PostalTradeAddress');
  // MINIMUM's TradeAddressType permits ONLY CountryID — no postcode, lines, city
  // or subdivision (verified against the Factur-X 1.08 MINIMUM RAM XSD).
  if (profile !== ZugferdProfile.MINIMUM) {
    addr.ele(NS_RAM, 'ram:PostcodeCode').txt(party.address.zip);
    addr.ele(NS_RAM, 'ram:LineOne').txt(party.address.street);
    if (party.address.additionalStreet) {
      addr.ele(NS_RAM, 'ram:LineTwo').txt(party.address.additionalStreet);
    }
    addr.ele(NS_RAM, 'ram:CityName').txt(party.address.city);
  }
  addr.ele(NS_RAM, 'ram:CountryID').txt(party.address.countryCode);
  if (profile !== ZugferdProfile.MINIMUM && party.address.countrySubdivision) {
    addr.ele(NS_RAM, 'ram:CountrySubDivisionName').txt(party.address.countrySubdivision);
  }

  // URIUniversalCommunication (BT-34/BT-35 electronic address) — sits AFTER
  // PostalTradeAddress and BEFORE SpecifiedTaxRegistration in TradePartyType.
  // MINIMUM's TradePartyType has no URIUniversalCommunication element; all other
  // profiles permit it (verified against the Factur-X 1.08 RAM XSDs). schemeID
  // (EAS code) defaults to 'EM' (email) and is always emitted for determinism.
  if (party.electronicAddress && profile !== ZugferdProfile.MINIMUM) {
    p.ele(NS_RAM, 'ram:URIUniversalCommunication')
      .ele(NS_RAM, 'ram:URIID', {
        schemeID: party.electronicAddress.scheme ?? 'EM',
      })
      .txt(party.electronicAddress.value);
  }

  if (party.vatId) {
    p.ele(NS_RAM, 'ram:SpecifiedTaxRegistration')
      .ele(NS_RAM, 'ram:ID', { schemeID: 'VA' })
      .txt(party.vatId);
  }
}

// ---------------------------------------------------------------------------
// Payment Means
// ---------------------------------------------------------------------------

/**
 * Appends ram:SpecifiedTradeSettlementPaymentMeans.
 *
 * Profile-aware: the BASIC and BASICWL TradeSettlementPaymentMeansType does NOT
 * permit PayeeSpecifiedCreditorFinancialInstitution (the BIC) — it is only valid
 * for EN16931, EXTENDED and XRECHNUNG (which validates against the EN16931 XSD).
 */
export function buildPaymentMeans(
  parent: XMLBuilder,
  means: PaymentMeans,
  profile: ZugferdProfile,
): void {
  const pm = parent.ele(NS_RAM, 'ram:SpecifiedTradeSettlementPaymentMeans');
  pm.ele(NS_RAM, 'ram:TypeCode').txt(means.typeCode);

  if (means.payeeIban) {
    pm.ele(NS_RAM, 'ram:PayeePartyCreditorFinancialAccount')
      .ele(NS_RAM, 'ram:IBANID')
      .txt(means.payeeIban);
  }

  const bicAllowed =
    profile !== ZugferdProfile.BASIC && profile !== ZugferdProfile.BASICWL;
  if (means.payeeBic && bicAllowed) {
    pm.ele(NS_RAM, 'ram:PayeeSpecifiedCreditorFinancialInstitution')
      .ele(NS_RAM, 'ram:BICID')
      .txt(means.payeeBic);
  }
}

// ---------------------------------------------------------------------------
// Tax Breakdown
// ---------------------------------------------------------------------------

/**
 * Appends ram:ApplicableTradeTax for a header-level tax breakdown.
 */
export function buildTaxBreakdown(parent: XMLBuilder, tax: TaxBreakdown): void {
  const t = parent.ele(NS_RAM, 'ram:ApplicableTradeTax');
  t.ele(NS_RAM, 'ram:CalculatedAmount').txt(toDecimalString(tax.calculatedAmount, 2));
  t.ele(NS_RAM, 'ram:TypeCode').txt('VAT');
  if (tax.exemptionReason) {
    t.ele(NS_RAM, 'ram:ExemptionReason').txt(tax.exemptionReason);
  }
  t.ele(NS_RAM, 'ram:BasisAmount').txt(toDecimalString(tax.basisAmount, 2));
  t.ele(NS_RAM, 'ram:CategoryCode').txt(tax.categoryCode);
  t.ele(NS_RAM, 'ram:RateApplicablePercent').txt(toDecimalString(tax.ratePercent, 2));
}

// ---------------------------------------------------------------------------
// Line Item
// ---------------------------------------------------------------------------

/**
 * Appends ram:IncludedSupplyChainTradeLineItem for a line item.
 *
 * @param parent   Parent element (rsm:SupplyChainTradeTransaction)
 * @param item     The line item
 * @param profile  The target profile — controls sub-line emission (EXTENDED only)
 */
export function buildLineItem(parent: XMLBuilder, item: Item, profile: ZugferdProfile): void {
  const line = parent.ele(NS_RAM, 'ram:IncludedSupplyChainTradeLineItem');

  // AssociatedDocumentLineDocument
  line.ele(NS_RAM, 'ram:AssociatedDocumentLineDocument')
    .ele(NS_RAM, 'ram:LineID').txt(item.id);

  // SpecifiedTradeProduct
  const product = line.ele(NS_RAM, 'ram:SpecifiedTradeProduct');
  product.ele(NS_RAM, 'ram:Name').txt(item.product.name);
  if (item.product.description) {
    product.ele(NS_RAM, 'ram:Description').txt(item.product.description);
  }

  // SpecifiedLineTradeAgreement
  line
    .ele(NS_RAM, 'ram:SpecifiedLineTradeAgreement')
    .ele(NS_RAM, 'ram:NetPriceProductTradePrice')
    .ele(NS_RAM, 'ram:ChargeAmount')
    .txt(toDecimalString(item.unitPrice, 2));

  // SpecifiedLineTradeDelivery
  line
    .ele(NS_RAM, 'ram:SpecifiedLineTradeDelivery')
    .ele(NS_RAM, 'ram:BilledQuantity', { unitCode: item.product.unitCode })
    .txt(toDecimalString(item.quantity, 4));

  // SpecifiedLineTradeSettlement
  const settlement = line.ele(NS_RAM, 'ram:SpecifiedLineTradeSettlement');

  const tax = settlement.ele(NS_RAM, 'ram:ApplicableTradeTax');
  tax.ele(NS_RAM, 'ram:TypeCode').txt('VAT');
  tax.ele(NS_RAM, 'ram:CategoryCode').txt(item.product.vatCategoryCode);
  tax.ele(NS_RAM, 'ram:RateApplicablePercent').txt(
    toDecimalString(item.product.vatRatePercent, 2),
  );

  const lineNet = roundHalfUp(item.unitPrice.mul(item.quantity), 2);
  settlement
    .ele(NS_RAM, 'ram:SpecifiedTradeSettlementLineMonetarySummation')
    .ele(NS_RAM, 'ram:LineTotalAmount')
    .txt(toDecimalString(lineNet, 2));

  // Sub-line items (EXTENDED profile only).
  // The CII SupplyChainTradeLineItemType forbids nesting a line inside a line;
  // sub-lines are emitted as SIBLING top-level IncludedSupplyChainTradeLineItem
  // elements that reference their parent via ParentLineID in the
  // DocumentLineDocument (verified against the Factur-X 1.08 EXTENDED RAM XSD).
  if (profile === ZugferdProfile.EXTENDED) {
    if (item.subItems?.length) {
      for (const sub of item.subItems) {
        buildSubLineItem(parent, item.id, sub);
      }
    }
  }
}

/**
 * Appends a sub-line item as a sibling top-level line referencing its parent
 * via ParentLineID (EXTENDED only).
 */
function buildSubLineItem(
  parent: XMLBuilder,
  parentLineId: string,
  sub: SubLineItem,
): void {
  const subLine = parent.ele(NS_RAM, 'ram:IncludedSupplyChainTradeLineItem');

  subLine
    .ele(NS_RAM, 'ram:AssociatedDocumentLineDocument')
    .ele(NS_RAM, 'ram:LineID').txt(sub.id)
    .up()
    .ele(NS_RAM, 'ram:ParentLineID').txt(parentLineId);

  subLine.ele(NS_RAM, 'ram:SpecifiedTradeProduct').ele(NS_RAM, 'ram:Name').txt(sub.product.name);

  subLine
    .ele(NS_RAM, 'ram:SpecifiedLineTradeAgreement')
    .ele(NS_RAM, 'ram:NetPriceProductTradePrice')
    .ele(NS_RAM, 'ram:ChargeAmount')
    .txt(toDecimalString(sub.unitPrice, 2));

  subLine
    .ele(NS_RAM, 'ram:SpecifiedLineTradeDelivery')
    .ele(NS_RAM, 'ram:BilledQuantity', { unitCode: sub.product.unitCode })
    .txt(toDecimalString(sub.quantity, 4));

  const subSettlement = subLine.ele(NS_RAM, 'ram:SpecifiedLineTradeSettlement');
  const subTax = subSettlement.ele(NS_RAM, 'ram:ApplicableTradeTax');
  subTax.ele(NS_RAM, 'ram:TypeCode').txt('VAT');
  subTax.ele(NS_RAM, 'ram:CategoryCode').txt(sub.product.vatCategoryCode);
  subTax
    .ele(NS_RAM, 'ram:RateApplicablePercent')
    .txt(toDecimalString(sub.product.vatRatePercent, 2));

  const subNet = roundHalfUp(sub.unitPrice.mul(sub.quantity), 2);
  subSettlement
    .ele(NS_RAM, 'ram:SpecifiedTradeSettlementLineMonetarySummation')
    .ele(NS_RAM, 'ram:LineTotalAmount')
    .txt(toDecimalString(subNet, 2));
}

// ---------------------------------------------------------------------------
// Document-level Allowance / Charge
// ---------------------------------------------------------------------------

/**
 * Appends ram:SpecifiedTradeAllowanceCharge for a document-level allowance or charge.
 */
export function buildDocumentAllowanceCharge(
  parent: XMLBuilder,
  item: Allowance | Charge,
  isCharge: boolean,
): void {
  const ac = parent.ele(NS_RAM, 'ram:SpecifiedTradeAllowanceCharge');

  ac
    .ele(NS_RAM, 'ram:ChargeIndicator')
    .ele(NS_UDT, 'udt:Indicator')
    .txt(isCharge ? 'true' : 'false');

  if (item.isPercent && item.baseAmount) {
    ac
      .ele(NS_RAM, 'ram:CalculationPercent')
      .txt(
        toDecimalString(item.amount.div(item.baseAmount).mul(100), 2),
      );
  }

  if (item.baseAmount) {
    ac.ele(NS_RAM, 'ram:BasisAmount').txt(toDecimalString(item.baseAmount, 2));
  }

  ac.ele(NS_RAM, 'ram:ActualAmount').txt(toDecimalString(item.amount, 2));

  if (item.reasonCode) {
    ac.ele(NS_RAM, 'ram:ReasonCode').txt(item.reasonCode);
  }

  if (item.reason) {
    ac.ele(NS_RAM, 'ram:Reason').txt(item.reason);
  }

  if (item.taxCategoryCode) {
    const catTax = ac.ele(NS_RAM, 'ram:CategoryTradeTax');
    catTax.ele(NS_RAM, 'ram:TypeCode').txt('VAT');
    catTax.ele(NS_RAM, 'ram:CategoryCode').txt(item.taxCategoryCode);
    if (item.taxRatePercent !== undefined) {
      catTax
        .ele(NS_RAM, 'ram:RateApplicablePercent')
        .txt(toDecimalString(item.taxRatePercent, 2));
    }
  }
}

// ---------------------------------------------------------------------------
// Monetary Summation
// ---------------------------------------------------------------------------

/**
 * Appends ram:SpecifiedTradeSettlementHeaderMonetarySummation.
 *
 * Profile-aware: MINIMUM's TradeSettlementHeaderMonetarySummationType omits
 * LineTotalAmount (its sequence is TaxBasisTotalAmount, TaxTotalAmount,
 * GrandTotalAmount, DuePayableAmount). All other profiles also emit
 * LineTotalAmount first. Verified against the Factur-X 1.08 RAM XSD.
 */
export function buildMonetarySummation(
  parent: XMLBuilder,
  totals: Totals,
  profile: ZugferdProfile,
  currency: string,
): void {
  const sum = parent.ele(NS_RAM, 'ram:SpecifiedTradeSettlementHeaderMonetarySummation');

  if (profile !== ZugferdProfile.MINIMUM) {
    sum.ele(NS_RAM, 'ram:LineTotalAmount').txt(toDecimalString(totals.lineTotal, 2));
  }
  sum.ele(NS_RAM, 'ram:TaxBasisTotalAmount').txt(toDecimalString(totals.taxBasisTotal, 2));
  // BT-110 TaxTotalAmount is the one header amount the CII binding requires to
  // carry @currencyID. EN16931 BR-CO-15 selects it by currency, so omitting the
  // attribute makes strict validators read the tax total as 0 (false mismatch).
  sum
    .ele(NS_RAM, 'ram:TaxTotalAmount', { currencyID: currency })
    .txt(toDecimalString(totals.taxTotal, 2));
  sum.ele(NS_RAM, 'ram:GrandTotalAmount').txt(toDecimalString(totals.grandTotal, 2));
  sum.ele(NS_RAM, 'ram:DuePayableAmount').txt(toDecimalString(totals.dueAmount, 2));
}
