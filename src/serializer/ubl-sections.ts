/**
 * UBL 2.1 section builder helpers used by ubl.ts.
 *
 * Each builder accepts a parent xmlbuilder2 node and appends child elements to it.
 * All string values pass through xmlbuilder2's .ele()/.txt() pipeline which
 * auto-escapes <, >, &, ", ' — no raw string interpolation (T-03W1A-01).
 *
 * Namespace declarations live on the document root (ubl.ts); builders here
 * reference the same NS_CAC and NS_CBC URIs so namespace context is consistent.
 */

import type { XMLBuilder } from 'xmlbuilder2/lib/interfaces.js';
import type { TradeParty } from '../model/party.js';
import type { Item } from '../model/item.js';
import type { TaxBreakdown } from '../model/tax.js';
import type { Allowance, Charge } from '../model/allowance.js';
import type { PaymentMeans, PaymentTerms } from '../model/payment.js';
import type { Totals } from '../utils/money.js';
import { toDecimalString, roundHalfUp } from '../utils/money.js';
import { Decimal } from 'decimal.js';

// ---------------------------------------------------------------------------
// UBL 2.1 namespace URIs — must match xmlns declarations in ubl.ts root.
// ---------------------------------------------------------------------------
const NS_CAC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
const NS_CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';

// ---------------------------------------------------------------------------
// Party
// ---------------------------------------------------------------------------

/**
 * Appends cac:AccountingSupplierParty or cac:AccountingCustomerParty with
 * full cac:Party subtree.
 *
 * UBL party sequence (xsd:sequence-ordered):
 *   cac:Party/cac:PartyName → cac:PostalAddress → cac:PartyTaxScheme* → cac:PartyLegalEntity
 */
export function buildUblParty(
  parent: XMLBuilder,
  role: 'AccountingSupplierParty' | 'AccountingCustomerParty',
  party: TradeParty,
): void {
  const wrapper = parent.ele(NS_CAC, `cac:${role}`);
  const p = wrapper.ele(NS_CAC, 'cac:Party');

  // cbc:EndpointID (BT-34/BT-35 electronic address) — FIRST child of cac:Party
  // in the UBL PartyType sequence. schemeID is the EAS code, defaulting to 'EM'.
  if (party.electronicAddress) {
    p.ele(NS_CBC, 'cbc:EndpointID', {
      schemeID: party.electronicAddress.scheme ?? 'EM',
    }).txt(party.electronicAddress.value);
  }

  // cac:PartyName
  p.ele(NS_CAC, 'cac:PartyName').ele(NS_CBC, 'cbc:Name').txt(party.name);

  // cac:PostalAddress
  const addr = p.ele(NS_CAC, 'cac:PostalAddress');
  if (party.address.street) {
    addr.ele(NS_CBC, 'cbc:StreetName').txt(party.address.street);
  }
  if (party.address.additionalStreet) {
    addr.ele(NS_CBC, 'cbc:AdditionalStreetName').txt(party.address.additionalStreet);
  }
  if (party.address.city) {
    addr.ele(NS_CBC, 'cbc:CityName').txt(party.address.city);
  }
  if (party.address.zip) {
    addr.ele(NS_CBC, 'cbc:PostalZone').txt(party.address.zip);
  }
  if (party.address.countryCode) {
    addr
      .ele(NS_CAC, 'cac:Country')
      .ele(NS_CBC, 'cbc:IdentificationCode')
      .txt(party.address.countryCode);
  }

  // cac:PartyTaxScheme for VAT number
  if (party.vatId) {
    const pts = p.ele(NS_CAC, 'cac:PartyTaxScheme');
    pts.ele(NS_CBC, 'cbc:CompanyID').txt(party.vatId);
    pts.ele(NS_CAC, 'cac:TaxScheme').ele(NS_CBC, 'cbc:ID').txt('VAT');
  }

  // cac:PartyLegalEntity for legal registration number
  if (party.legalRegistrationId) {
    const ple = p.ele(NS_CAC, 'cac:PartyLegalEntity');
    ple.ele(NS_CBC, 'cbc:CompanyID').txt(party.legalRegistrationId);
  }
}

// ---------------------------------------------------------------------------
// TaxTotal
// ---------------------------------------------------------------------------

/**
 * Appends cac:TaxTotal with total amount and one cac:TaxSubtotal per breakdown.
 */
export function buildUblTaxTotal(
  parent: XMLBuilder,
  taxBreakdowns: TaxBreakdown[],
  currency: string,
): void {
  const taxTotal = parent.ele(NS_CAC, 'cac:TaxTotal');

  // Compute total tax amount from breakdowns
  let totalTaxAmount = new Decimal('0');
  for (const td of taxBreakdowns) {
    totalTaxAmount = totalTaxAmount.plus(td.calculatedAmount);
  }
  taxTotal
    .ele(NS_CBC, 'cbc:TaxAmount', { currencyID: currency })
    .txt(toDecimalString(totalTaxAmount, 2));

  for (const td of taxBreakdowns) {
    const sub = taxTotal.ele(NS_CAC, 'cac:TaxSubtotal');
    sub
      .ele(NS_CBC, 'cbc:TaxableAmount', { currencyID: currency })
      .txt(toDecimalString(td.basisAmount, 2));
    sub
      .ele(NS_CBC, 'cbc:TaxAmount', { currencyID: currency })
      .txt(toDecimalString(td.calculatedAmount, 2));
    const cat = sub.ele(NS_CAC, 'cac:TaxCategory');
    cat.ele(NS_CBC, 'cbc:ID').txt(td.categoryCode);
    cat.ele(NS_CBC, 'cbc:Percent').txt(toDecimalString(td.ratePercent, 2));
    cat.ele(NS_CAC, 'cac:TaxScheme').ele(NS_CBC, 'cbc:ID').txt('VAT');
  }
}

// ---------------------------------------------------------------------------
// LegalMonetaryTotal
// ---------------------------------------------------------------------------

/**
 * Appends cac:LegalMonetaryTotal.
 *
 * UBL canonical sequence: LineExtensionAmount → TaxExclusiveAmount →
 * TaxInclusiveAmount → AllowanceTotalAmount? → ChargeTotalAmount? → PayableAmount
 */
export function buildUblLegalMonetaryTotal(
  parent: XMLBuilder,
  totals: Totals,
  currency: string,
  allowances: { amount: Decimal }[],
  charges: { amount: Decimal }[],
): void {
  const lmt = parent.ele(NS_CAC, 'cac:LegalMonetaryTotal');

  lmt
    .ele(NS_CBC, 'cbc:LineExtensionAmount', { currencyID: currency })
    .txt(toDecimalString(totals.lineTotal, 2));
  lmt
    .ele(NS_CBC, 'cbc:TaxExclusiveAmount', { currencyID: currency })
    .txt(toDecimalString(totals.taxBasisTotal, 2));
  lmt
    .ele(NS_CBC, 'cbc:TaxInclusiveAmount', { currencyID: currency })
    .txt(toDecimalString(totals.grandTotal, 2));

  if (allowances.length > 0) {
    const allowanceSum = allowances.reduce(
      (acc, a) => acc.plus(roundHalfUp(a.amount, 2)),
      new Decimal('0'),
    );
    lmt
      .ele(NS_CBC, 'cbc:AllowanceTotalAmount', { currencyID: currency })
      .txt(toDecimalString(allowanceSum, 2));
  }

  if (charges.length > 0) {
    const chargeSum = charges.reduce(
      (acc, c) => acc.plus(roundHalfUp(c.amount, 2)),
      new Decimal('0'),
    );
    lmt
      .ele(NS_CBC, 'cbc:ChargeTotalAmount', { currencyID: currency })
      .txt(toDecimalString(chargeSum, 2));
  }

  lmt
    .ele(NS_CBC, 'cbc:PayableAmount', { currencyID: currency })
    .txt(toDecimalString(totals.dueAmount, 2));
}

// ---------------------------------------------------------------------------
// PaymentMeans
// ---------------------------------------------------------------------------

/**
 * Appends cac:PaymentMeans.
 */
export function buildUblPaymentMeans(parent: XMLBuilder, means: PaymentMeans): void {
  const pm = parent.ele(NS_CAC, 'cac:PaymentMeans');
  pm.ele(NS_CBC, 'cbc:PaymentMeansCode').txt(means.typeCode);

  if (means.paymentReference) {
    pm.ele(NS_CBC, 'cbc:PaymentID').txt(means.paymentReference);
  }

  if (means.payeeIban) {
    const pfa = pm.ele(NS_CAC, 'cac:PayeeFinancialAccount');
    pfa.ele(NS_CBC, 'cbc:ID').txt(means.payeeIban);
    if (means.payeeBic) {
      pfa
        .ele(NS_CAC, 'cac:FinancialInstitutionBranch')
        .ele(NS_CBC, 'cbc:ID')
        .txt(means.payeeBic);
    }
  }
}

// ---------------------------------------------------------------------------
// PaymentTerms
// ---------------------------------------------------------------------------

/**
 * Appends cac:PaymentTerms/cbc:Note.
 */
export function buildUblPaymentTerms(parent: XMLBuilder, terms: PaymentTerms): void {
  if (!terms.description) return;
  parent.ele(NS_CAC, 'cac:PaymentTerms').ele(NS_CBC, 'cbc:Note').txt(terms.description);
}

// ---------------------------------------------------------------------------
// InvoiceLine
// ---------------------------------------------------------------------------

/**
 * Appends cac:InvoiceLine.
 *
 * UBL canonical sequence: ID → Note? → InvoicedQuantity → LineExtensionAmount
 *   → Item → Price (AllowanceCharge INSIDE Price, not at InvoiceLine level)
 */
export function buildUblInvoiceLine(
  parent: XMLBuilder,
  item: Item,
  currency: string,
): void {
  const line = parent.ele(NS_CAC, 'cac:InvoiceLine');
  _buildUblLineCore(line, item, currency, false);
}

// ---------------------------------------------------------------------------
// CreditNoteLine
// ---------------------------------------------------------------------------

/**
 * Appends cac:CreditNoteLine — identical to InvoiceLine except element names:
 *   cac:CreditNoteLine, cbc:CreditedQuantity (not InvoicedQuantity).
 */
export function buildUblCreditNoteLine(
  parent: XMLBuilder,
  item: Item,
  currency: string,
): void {
  const line = parent.ele(NS_CAC, 'cac:CreditNoteLine');
  _buildUblLineCore(line, item, currency, true);
}

/**
 * Shared core for InvoiceLine and CreditNoteLine — isCreditNote toggles quantity element.
 */
function _buildUblLineCore(
  line: XMLBuilder,
  item: Item,
  currency: string,
  isCreditNote: boolean,
): void {
  // ID
  line.ele(NS_CBC, 'cbc:ID').txt(item.id);

  // Note (optional)
  if (item.note) {
    line.ele(NS_CBC, 'cbc:Note').txt(item.note);
  }

  // Quantity element name differs between Invoice and CreditNote
  const quantityElement = isCreditNote ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity';
  line
    .ele(NS_CBC, quantityElement, { unitCode: item.product.unitCode })
    .txt(toDecimalString(item.quantity, 4));

  // LineExtensionAmount = quantity × unitPrice − line allowances + line charges
  let lineNet = roundHalfUp(item.unitPrice.mul(item.quantity), 2);
  for (const a of item.allowances ?? []) {
    lineNet = lineNet.minus(roundHalfUp(a.amount, 2));
  }
  for (const c of item.charges ?? []) {
    lineNet = lineNet.plus(roundHalfUp(c.amount, 2));
  }
  line
    .ele(NS_CBC, 'cbc:LineExtensionAmount', { currencyID: currency })
    .txt(toDecimalString(lineNet, 2));

  // cac:Item
  const itemEl = line.ele(NS_CAC, 'cac:Item');
  if (item.product.description) {
    itemEl.ele(NS_CBC, 'cbc:Description').txt(item.product.description);
  }
  itemEl.ele(NS_CBC, 'cbc:Name').txt(item.product.name);

  if (item.product.sellerAssignedId) {
    itemEl
      .ele(NS_CAC, 'cac:SellersItemIdentification')
      .ele(NS_CBC, 'cbc:ID')
      .txt(item.product.sellerAssignedId);
  }
  if (item.product.buyerAssignedId) {
    itemEl
      .ele(NS_CAC, 'cac:BuyersItemIdentification')
      .ele(NS_CBC, 'cbc:ID')
      .txt(item.product.buyerAssignedId);
  }

  // cac:ClassifiedTaxCategory
  const taxCat = itemEl.ele(NS_CAC, 'cac:ClassifiedTaxCategory');
  taxCat.ele(NS_CBC, 'cbc:ID').txt(item.product.vatCategoryCode);
  taxCat.ele(NS_CBC, 'cbc:Percent').txt(toDecimalString(item.product.vatRatePercent, 2));
  taxCat.ele(NS_CAC, 'cac:TaxScheme').ele(NS_CBC, 'cbc:ID').txt('VAT');

  // cac:Price — AllowanceCharge goes INSIDE Price block (Pitfall 7)
  const priceEl = line.ele(NS_CAC, 'cac:Price');
  priceEl
    .ele(NS_CBC, 'cbc:PriceAmount', { currencyID: currency })
    .txt(toDecimalString(item.unitPrice, 2));

  // Line-level allowances as AllowanceCharge inside cac:Price
  for (const a of item.allowances ?? []) {
    _buildUblAllowanceChargeInPrice(priceEl, a.amount, false, currency, a.reason);
  }
  // Line-level charges as AllowanceCharge inside cac:Price
  for (const c of item.charges ?? []) {
    _buildUblAllowanceChargeInPrice(priceEl, c.amount, true, currency, c.reason);
  }
}

/**
 * Appends cac:AllowanceCharge inside a cac:Price element (line-level discount/charge).
 */
function _buildUblAllowanceChargeInPrice(
  priceEl: XMLBuilder,
  amount: Decimal,
  isCharge: boolean,
  currency: string,
  reason?: string,
): void {
  const ac = priceEl.ele(NS_CAC, 'cac:AllowanceCharge');
  ac.ele(NS_CBC, 'cbc:ChargeIndicator').txt(isCharge ? 'true' : 'false');
  if (reason) {
    ac.ele(NS_CBC, 'cbc:AllowanceChargeReason').txt(reason);
  }
  ac.ele(NS_CBC, 'cbc:Amount', { currencyID: currency }).txt(toDecimalString(amount, 2));
}

// ---------------------------------------------------------------------------
// Document-level AllowanceCharge
// ---------------------------------------------------------------------------

/**
 * Appends a document-level cac:AllowanceCharge (header level, not inside Price).
 */
export function buildUblDocAllowanceCharge(
  parent: XMLBuilder,
  ac: Allowance | Charge,
  isCharge: boolean,
  currency: string,
): void {
  const el = parent.ele(NS_CAC, 'cac:AllowanceCharge');
  el.ele(NS_CBC, 'cbc:ChargeIndicator').txt(isCharge ? 'true' : 'false');

  if (ac.reasonCode) {
    el.ele(NS_CBC, 'cbc:AllowanceChargeReasonCode').txt(ac.reasonCode);
  }
  if (ac.reason) {
    el.ele(NS_CBC, 'cbc:AllowanceChargeReason').txt(ac.reason);
  }

  if (ac.isPercent && ac.baseAmount) {
    const pct = ac.amount.div(ac.baseAmount).mul(100);
    el.ele(NS_CBC, 'cbc:MultiplierFactorNumeric').txt(toDecimalString(pct, 2));
  }

  if (ac.baseAmount) {
    el
      .ele(NS_CBC, 'cbc:BaseAmount', { currencyID: currency })
      .txt(toDecimalString(ac.baseAmount, 2));
  }

  el
    .ele(NS_CBC, 'cbc:Amount', { currencyID: currency })
    .txt(toDecimalString(ac.amount, 2));

  if (ac.taxCategoryCode) {
    const taxCat = el.ele(NS_CAC, 'cac:TaxCategory');
    taxCat.ele(NS_CBC, 'cbc:ID').txt(ac.taxCategoryCode);
    if (ac.taxRatePercent !== undefined) {
      taxCat.ele(NS_CBC, 'cbc:Percent').txt(toDecimalString(ac.taxRatePercent, 2));
    }
    taxCat.ele(NS_CAC, 'cac:TaxScheme').ele(NS_CBC, 'cbc:ID').txt('VAT');
  }
}
