/**
 * UBL 2.1 serializer for XRechnung 3.0.
 *
 * Dispatches on invoice.header.typeCode:
 *   381 (CANCELLATION) or 389 (CREDIT_NOTE) → ubl:CreditNote root
 *   all others                               → ubl:Invoice root
 *
 * Always emits:
 *   cbc:CustomizationID = XRechnung 3.0 CIUS URN
 *   cbc:ProfileID       = PEPPOL BIS Billing 3.0 URN
 *
 * Security: all string values pass through xmlbuilder2's .ele()/.txt() pipeline
 * which auto-escapes <, >, &, ", '. No raw string interpolation. (T-03W1A-01)
 */

import { create } from 'xmlbuilder2';
import type { Invoice } from '../model/invoice.js';
import { InvoiceType } from '../model/invoice.js';
import { computeTotals } from '../utils/money.js';
import {
  buildUblParty,
  buildUblTaxTotal,
  buildUblLegalMonetaryTotal,
  buildUblPaymentMeans,
  buildUblPaymentTerms,
  buildUblInvoiceLine,
  buildUblCreditNoteLine,
  buildUblDocAllowanceCharge,
} from './ubl-sections.js';
import {
  UBL_CUSTOMIZATION_ID,
  UBL_PROFILE_ID,
  NS_UBL_INVOICE,
  NS_UBL_CREDITNOTE,
  NS_CAC,
  NS_CBC,
} from './profile-urns.js';

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Serializes an Invoice to a UBL 2.1 XML string conforming to XRechnung 3.0
 * UBL CIUS (GENXR-01, GENXR-02, GENXR-04).
 *
 * @param invoice  The invoice object to serialize.
 * @returns        Pretty-printed UTF-8 XML string.
 */
export function serializeToUbl(invoice: Invoice): string {
  const isCredit =
    invoice.header.typeCode === InvoiceType.CANCELLATION ||
    invoice.header.typeCode === InvoiceType.CREDIT_NOTE;

  const rootName = isCredit ? 'ubl:CreditNote' : 'ubl:Invoice';
  const rootNs = isCredit ? NS_UBL_CREDITNOTE : NS_UBL_INVOICE;
  const typeCodeElement = isCredit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode';

  // 1. Document root with all three UBL namespace declarations.
  const doc = create({ version: '1.0', encoding: 'UTF-8' });
  const root = doc.ele(rootNs, rootName, {
    [`xmlns:${rootName.split(':')[0]}`]: rootNs,
    'xmlns:cac': NS_CAC,
    'xmlns:cbc': NS_CBC,
  });

  // 2. Canonical xsd:sequence for Invoice / CreditNote root header.

  // cbc:CustomizationID — XRechnung CIUS URN
  root.ele(NS_CBC, 'cbc:CustomizationID').txt(UBL_CUSTOMIZATION_ID);

  // cbc:ProfileID — business process URN
  root.ele(NS_CBC, 'cbc:ProfileID').txt(UBL_PROFILE_ID);

  // cbc:ID — invoice number
  root.ele(NS_CBC, 'cbc:ID').txt(invoice.header.id);

  // cbc:IssueDate — ISO 8601 YYYY-MM-DD (Pitfall 5: UBL uses dashes, not YYYYMMDD)
  root
    .ele(NS_CBC, 'cbc:IssueDate')
    .txt(invoice.header.issueDate.toISOString().slice(0, 10));

  // cbc:DueDate (optional)
  if (invoice.header.dueDate) {
    root
      .ele(NS_CBC, 'cbc:DueDate')
      .txt(invoice.header.dueDate.toISOString().slice(0, 10));
  }

  // cbc:InvoiceTypeCode / cbc:CreditNoteTypeCode (Pitfall 6)
  root.ele(NS_CBC, typeCodeElement).txt(invoice.header.typeCode);

  // cbc:Note (optional)
  if (invoice.header.note) {
    root.ele(NS_CBC, 'cbc:Note').txt(invoice.header.note);
  }

  // cbc:DocumentCurrencyCode
  root.ele(NS_CBC, 'cbc:DocumentCurrencyCode').txt(invoice.header.currency);

  // cbc:TaxCurrencyCode (optional)
  if (invoice.header.taxCurrency) {
    root.ele(NS_CBC, 'cbc:TaxCurrencyCode').txt(invoice.header.taxCurrency);
  }

  // cbc:BuyerReference — mandatory for XRechnung (BT-10 / Leitweg-ID)
  // Fallback when absent: 'Leitweg-Id nicht angegeben'
  const buyerRef = invoice.header.buyerReference ?? 'Leitweg-Id nicht angegeben';
  root.ele(NS_CBC, 'cbc:BuyerReference').txt(buyerRef);

  // cac:OrderReference (optional)
  if (invoice.header.purchaseOrderRef) {
    root
      .ele(NS_CAC, 'cac:OrderReference')
      .ele(NS_CBC, 'cbc:ID')
      .txt(invoice.header.purchaseOrderRef);
  }

  // 3. cac:AccountingSupplierParty
  buildUblParty(root, 'AccountingSupplierParty', invoice.seller);

  // 4. cac:AccountingCustomerParty
  buildUblParty(root, 'AccountingCustomerParty', invoice.buyer);

  // 5. cac:Delivery (optional)
  if (invoice.header.deliveryDate) {
    root
      .ele(NS_CAC, 'cac:Delivery')
      .ele(NS_CBC, 'cbc:ActualDeliveryDate')
      .txt(invoice.header.deliveryDate.toISOString().slice(0, 10));
  }

  // 6. cac:PaymentMeans (optional)
  if (invoice.paymentMeans) {
    buildUblPaymentMeans(root, invoice.paymentMeans);
  }

  // 7. cac:PaymentTerms (optional)
  if (invoice.paymentTerms) {
    buildUblPaymentTerms(root, invoice.paymentTerms);
  }

  // 8. cac:AllowanceCharge — document-level allowances then charges
  for (const allowance of invoice.allowances ?? []) {
    buildUblDocAllowanceCharge(root, allowance, false, invoice.header.currency);
  }
  for (const charge of invoice.charges ?? []) {
    buildUblDocAllowanceCharge(root, charge, true, invoice.header.currency);
  }

  // 9. Compute totals — never use caller-supplied values
  const lineInputs = (invoice.lines ?? []).map((item) => ({
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    vatRatePercent: item.product.vatRatePercent,
    allowances: item.allowances ?? [],
    charges: item.charges ?? [],
  }));
  const totals = computeTotals(
    lineInputs,
    invoice.allowances ?? [],
    invoice.charges ?? [],
  );

  // 10. cac:TaxTotal
  buildUblTaxTotal(root, invoice.taxBreakdowns ?? [], invoice.header.currency);

  // 11. cac:LegalMonetaryTotal
  buildUblLegalMonetaryTotal(
    root,
    totals,
    invoice.header.currency,
    invoice.allowances ?? [],
    invoice.charges ?? [],
  );

  // 12. cac:InvoiceLine* / cac:CreditNoteLine* (Pitfall 6)
  for (const item of invoice.lines ?? []) {
    if (isCredit) {
      buildUblCreditNoteLine(root, item, invoice.header.currency);
    } else {
      buildUblInvoiceLine(root, item, invoice.header.currency);
    }
  }

  return doc.end({ prettyPrint: true });
}
