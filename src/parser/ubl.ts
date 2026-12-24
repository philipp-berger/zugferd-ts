/**
 * UBL 2.1 XML parser — entry point (PARSE-02).
 *
 * Inverts the UBL serializer in `src/serializer/ubl.ts`: takes a UBL
 * Invoice or CreditNote XML string and reconstructs the typed {@link Invoice}.
 * Dispatches on the root element name (Invoice vs CreditNote).
 *
 * All date parsing goes through {@link parseUblDate} (YYYY-MM-DD) — never
 * through {@link parseCiiDate} (YYYYMMDD).
 *
 * PartyTaxScheme is forced to an array by UBL_ARRAY_TAGS. The loop checks
 * TaxScheme/ID for 'VAT' → vatId and silently skips unknown schemes
 * (Pitfall 8 guard).
 */

import { UBL_PARSER, getText, getAttr, parseDecimal, parseUblDate, asArray, type CiiNode } from './shared.js';
import type { Invoice, InvoiceHeader } from '../model/invoice.js';
import { InvoiceType } from '../model/invoice.js';
import type { TradeParty, PostalAddress } from '../model/party.js';
import type { Item, Product, LineAllowance, LineCharge } from '../model/item.js';
import type { TaxBreakdown } from '../model/tax.js';
import { TaxCategoryCode } from '../model/tax.js';
import type { Allowance, Charge } from '../model/allowance.js';
import type { PaymentMeans, PaymentTerms } from '../model/payment.js';
import { Decimal } from 'decimal.js';

// ---------------------------------------------------------------------------
// Party
// ---------------------------------------------------------------------------

/**
 * Parse a UBL `cac:Party` node into a typed {@link TradeParty}.
 *
 * PartyTaxScheme with TaxScheme/ID='VAT' → vatId.
 * PartyLegalEntity/CompanyID → legalRegistrationId.
 * Unrecognised TaxScheme IDs are silently skipped (Pitfall 8).
 */
function parseUblParty(node: CiiNode, role: string): TradeParty {
  if (node === undefined || node === null || typeof node !== 'object') {
    throw new Error(`UBL: ${role} node is missing or invalid`);
  }

  const name = getText(node.PartyName?.Name);
  if (!name) throw new Error(`UBL: ${role} missing PartyName/Name`);

  const addrNode = node.PostalAddress;
  if (addrNode === undefined || addrNode === null || typeof addrNode !== 'object') {
    throw new Error(`UBL: ${role} missing PostalAddress`);
  }

  const address: PostalAddress = {
    street: getText(addrNode.StreetName) ?? '',
    city: getText(addrNode.CityName) ?? '',
    zip: getText(addrNode.PostalZone) ?? '',
    countryCode: getText(addrNode.Country?.IdentificationCode) ?? '',
  };
  const additionalStreet = getText(addrNode.AdditionalStreetName);
  if (additionalStreet !== undefined) address.additionalStreet = additionalStreet;

  // Loop over PartyTaxScheme array (UBL_ARRAY_TAGS guarantees array)
  let vatId: string | undefined;
  for (const scheme of asArray<CiiNode>(node.PartyTaxScheme)) {
    const schemeId = getText(scheme?.TaxScheme?.ID);
    const companyId = getText(scheme?.CompanyID);
    if (schemeId === 'VAT' && companyId !== undefined) {
      vatId = companyId;
    }
    // 'FC' (Steuernummer / BT-32) — no dedicated model field; silently skipped
  }

  const legalRegistrationId = getText(node.PartyLegalEntity?.CompanyID);

  // cbc:EndpointID (BT-34/BT-35) → electronicAddress {value, scheme}.
  let electronicAddress: { value: string; scheme?: string } | undefined;
  const endpointValue = getText(node.EndpointID);
  if (endpointValue !== undefined) {
    const endpointScheme = getAttr(node.EndpointID, 'schemeID');
    electronicAddress = {
      value: endpointValue,
      ...(endpointScheme !== undefined && { scheme: endpointScheme }),
    };
  }

  const party: TradeParty = { name, address };
  if (vatId !== undefined) party.vatId = vatId;
  if (legalRegistrationId !== undefined) party.legalRegistrationId = legalRegistrationId;
  if (electronicAddress !== undefined) party.electronicAddress = electronicAddress;

  return party;
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

/**
 * Map an InvoiceTypeCode string to the {@link InvoiceType} enum.
 * CreditNote root elements always resolve to {@link InvoiceType.CREDIT_NOTE}
 * regardless of CreditNoteTypeCode.
 */
function mapTypeCode(raw: string | undefined, isCredit: boolean): InvoiceType {
  if (isCredit) return InvoiceType.CREDIT_NOTE;
  switch (raw) {
    case '380': return InvoiceType.INVOICE;
    case '381': return InvoiceType.CANCELLATION;
    case '384': return InvoiceType.CORRECTION;
    case '389': return InvoiceType.CREDIT_NOTE;
    default:    return InvoiceType.INVOICE;
  }
}

function parseUblHeader(root: CiiNode, isCredit: boolean): InvoiceHeader {
  const id = getText(root.ID);
  if (!id) throw new Error('UBL: missing cbc:ID (invoice number)');

  const issueDate = parseUblDate(root.IssueDate);
  if (!issueDate) throw new Error('UBL: missing cbc:IssueDate');

  const dueDate = parseUblDate(root.DueDate);
  const rawTypeCode = getText(isCredit ? root.CreditNoteTypeCode : root.InvoiceTypeCode);
  const typeCode = mapTypeCode(rawTypeCode, isCredit);

  const currency = getText(root.DocumentCurrencyCode);
  if (!currency) throw new Error('UBL: missing cbc:DocumentCurrencyCode');

  const buyerReference = getText(root.BuyerReference);
  const purchaseOrderRef = getText(root.OrderReference?.ID);
  const note = getText(root.Note);

  const header: InvoiceHeader = { id, typeCode, issueDate, currency };
  if (dueDate !== undefined) header.dueDate = dueDate;
  if (buyerReference !== undefined) header.buyerReference = buyerReference;
  if (purchaseOrderRef !== undefined) header.purchaseOrderRef = purchaseOrderRef;
  if (note !== undefined) header.note = note;

  return header;
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

function parseUblLine(line: CiiNode, isCredit: boolean): Item {
  const id = getText(line.ID);
  if (!id) throw new Error('UBL line: missing cbc:ID');

  const quantityEl = isCredit ? line.CreditedQuantity : line.InvoicedQuantity;
  const quantity = parseDecimal(quantityEl);
  if (!quantity) throw new Error(`UBL line ${id}: missing quantity element`);
  const unitCode = getAttr(quantityEl, 'unitCode') ?? 'C62';

  const unitPrice = parseDecimal(line.Price?.PriceAmount);
  if (!unitPrice) throw new Error(`UBL line ${id}: missing Price/PriceAmount`);

  const itemName = getText(line.Item?.Name);
  if (!itemName) throw new Error(`UBL line ${id}: missing Item/Name`);

  const vatCategoryCodeRaw = getText(line.Item?.ClassifiedTaxCategory?.ID);
  const vatCategoryCode = (vatCategoryCodeRaw ?? 'S') as TaxCategoryCode;
  const vatRatePercent = parseDecimal(line.Item?.ClassifiedTaxCategory?.Percent) ?? new Decimal(0);

  const product: Product = { name: itemName, unitCode, vatCategoryCode, vatRatePercent };

  const description = getText(line.Item?.Description);
  if (description !== undefined) product.description = description;

  const sellerAssignedId = getText(line.Item?.SellersItemIdentification?.ID);
  if (sellerAssignedId !== undefined) product.sellerAssignedId = sellerAssignedId;

  const buyerAssignedId = getText(line.Item?.BuyersItemIdentification?.ID);
  if (buyerAssignedId !== undefined) product.buyerAssignedId = buyerAssignedId;

  const note = getText(line.Note);

  const item: Item = { id, product, quantity, unitPrice };
  if (note !== undefined) item.note = note;

  // Line-level allowances/charges live inside cac:Price (Pitfall 7).
  const allowances: LineAllowance[] = [];
  const charges: LineCharge[] = [];
  for (const ac of asArray<CiiNode>(line.Price?.AllowanceCharge)) {
    const amount = parseDecimal(ac.Amount);
    if (amount === undefined) continue;
    const isCharge = getText(ac.ChargeIndicator) === 'true';
    const entry: LineAllowance & LineCharge = { amount };
    const reason = getText(ac.AllowanceChargeReason);
    if (reason !== undefined) entry.reason = reason;
    const reasonCode = getText(ac.AllowanceChargeReasonCode);
    if (reasonCode !== undefined) entry.reasonCode = reasonCode;
    (isCharge ? charges : allowances).push(entry);
  }
  if (allowances.length > 0) item.allowances = allowances;
  if (charges.length > 0) item.charges = charges;

  return item;
}

/** Parse cac:PaymentMeans → typed PaymentMeans (inverts buildUblPaymentMeans). */
function parseUblPaymentMeans(node: CiiNode): PaymentMeans | undefined {
  if (node === undefined || node === null || typeof node !== 'object') return undefined;
  const typeCode = getText(node.PaymentMeansCode);
  if (typeCode === undefined) return undefined;
  const means: PaymentMeans = { typeCode };
  const paymentReference = getText(node.PaymentID);
  if (paymentReference !== undefined) means.paymentReference = paymentReference;
  const payeeIban = getText(node.PayeeFinancialAccount?.ID);
  if (payeeIban !== undefined) means.payeeIban = payeeIban;
  const payeeBic = getText(node.PayeeFinancialAccount?.FinancialInstitutionBranch?.ID);
  if (payeeBic !== undefined) means.payeeBic = payeeBic;
  return means;
}

/** Parse cac:PaymentTerms/cbc:Note → typed PaymentTerms (inverts buildUblPaymentTerms). */
function parseUblPaymentTerms(node: CiiNode): PaymentTerms | undefined {
  const description = getText(node?.Note);
  if (description === undefined) return undefined;
  return { description };
}

/**
 * Parse document-level cac:AllowanceCharge entries (root level, NOT inside
 * cac:Price) into allowances/charges, split on cbc:ChargeIndicator.
 * Inverts buildUblDocAllowanceCharge.
 */
function parseUblDocAllowanceCharges(root: CiiNode): {
  allowances: Allowance[];
  charges: Charge[];
} {
  const allowances: Allowance[] = [];
  const charges: Charge[] = [];
  for (const ac of asArray<CiiNode>(root.AllowanceCharge)) {
    const amount = parseDecimal(ac.Amount);
    if (amount === undefined) continue;
    const isCharge = getText(ac.ChargeIndicator) === 'true';
    const entry: Allowance & Charge = { amount };
    const baseAmount = parseDecimal(ac.BaseAmount);
    if (baseAmount !== undefined) entry.baseAmount = baseAmount;
    if (getText(ac.MultiplierFactorNumeric) !== undefined) entry.isPercent = true;
    const reason = getText(ac.AllowanceChargeReason);
    if (reason !== undefined) entry.reason = reason;
    const reasonCode = getText(ac.AllowanceChargeReasonCode);
    if (reasonCode !== undefined) entry.reasonCode = reasonCode;
    const taxCat = getText(ac.TaxCategory?.ID);
    if (taxCat !== undefined) entry.taxCategoryCode = taxCat as TaxCategoryCode;
    const taxRate = parseDecimal(ac.TaxCategory?.Percent);
    if (taxRate !== undefined) entry.taxRatePercent = taxRate;
    (isCharge ? charges : allowances).push(entry);
  }
  return { allowances, charges };
}

function parseUblLines(root: CiiNode, isCredit: boolean): Item[] {
  const lineTag = isCredit ? root.CreditNoteLine : root.InvoiceLine;
  return asArray<CiiNode>(lineTag).map((line) => parseUblLine(line, isCredit));
}

// ---------------------------------------------------------------------------
// Tax breakdowns
// ---------------------------------------------------------------------------

function parseUblTaxBreakdowns(root: CiiNode): TaxBreakdown[] {
  const taxTotals = asArray<CiiNode>(root.TaxTotal);
  const firstTaxTotal = taxTotals[0];
  if (!firstTaxTotal) return [];

  return asArray<CiiNode>(firstTaxTotal.TaxSubtotal).map((sub) => {
    const categoryCode = (getText(sub.TaxCategory?.ID) ?? 'S') as TaxCategoryCode;
    const ratePercent = parseDecimal(sub.TaxCategory?.Percent) ?? new Decimal(0);
    const basisAmount = parseDecimal(sub.TaxableAmount) ?? new Decimal(0);
    const calculatedAmount = parseDecimal(sub.TaxAmount) ?? new Decimal(0);

    return { categoryCode, ratePercent, basisAmount, calculatedAmount };
  });
}

// ---------------------------------------------------------------------------
// Invoice assembly
// ---------------------------------------------------------------------------

function parseUblInvoiceNode(root: CiiNode, isCredit: boolean): Invoice {
  const header = parseUblHeader(root, isCredit);
  const seller = parseUblParty(root.AccountingSupplierParty?.Party, 'AccountingSupplierParty.Party');
  const buyer = parseUblParty(root.AccountingCustomerParty?.Party, 'AccountingCustomerParty.Party');
  const lines = parseUblLines(root, isCredit);
  const taxBreakdowns = parseUblTaxBreakdowns(root);

  const invoice: Invoice = { header, seller, buyer, lines, taxBreakdowns };

  const paymentMeans = parseUblPaymentMeans(root.PaymentMeans);
  if (paymentMeans !== undefined) invoice.paymentMeans = paymentMeans;

  const paymentTerms = parseUblPaymentTerms(root.PaymentTerms);
  if (paymentTerms !== undefined) invoice.paymentTerms = paymentTerms;

  const { allowances, charges } = parseUblDocAllowanceCharges(root);
  if (allowances.length > 0) invoice.allowances = allowances;
  if (charges.length > 0) invoice.charges = charges;

  return invoice;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse a UBL 2.1 Invoice or CreditNote XML string into a typed
 * {@link Invoice} (PARSE-02).
 *
 * Dispatches on the root element name after `removeNSPrefix` stripping:
 * - `Invoice` root → invoice parsing path
 * - `CreditNote` root → credit-note parsing path (typeCode always CREDIT_NOTE)
 *
 * Throws on malformed XML or when neither Invoice nor CreditNote root is found.
 */
export function parseUblXml(xml: string): Invoice {
  // Fast-fail: bare text that is clearly not XML
  const trimmed = xml.trim();
  if (trimmed.length === 0 || !trimmed.startsWith('<')) {
    throw new Error('UBL parse: malformed XML — input does not start with an XML element');
  }

  let parsed: CiiNode;
  try {
    parsed = UBL_PARSER.parse(xml);
  } catch (e) {
    throw new Error(
      `UBL parse: malformed XML — ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  if (parsed?.Invoice !== undefined && parsed.Invoice !== null) {
    return parseUblInvoiceNode(parsed.Invoice, false);
  }
  if (parsed?.CreditNote !== undefined && parsed.CreditNote !== null) {
    return parseUblInvoiceNode(parsed.CreditNote, true);
  }
  throw new Error('UBL parse: missing Invoice or CreditNote root element');
}
