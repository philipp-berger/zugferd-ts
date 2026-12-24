import { create } from 'xmlbuilder2';
import type { Invoice } from '../model/invoice.js';
import { ZugferdProfile } from '../model/invoice.js';
import { computeTotals } from '../utils/money.js';
import {
  buildExchangedDocument,
  buildTradeParty,
  buildPaymentMeans,
  buildTaxBreakdown,
  buildLineItem,
  buildDocumentAllowanceCharge,
  buildMonetarySummation,
} from './cii-sections.js';
import { PROFILE_URNS, UBL_PROFILE_ID } from './profile-urns.js';

// ---------------------------------------------------------------------------
// CII namespace URIs — same values as cii.ts, copied here to avoid circular
// dependency. These are stable constants defined by the UN/CEFACT standards.
// ---------------------------------------------------------------------------
const NS_RSM = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const NS_RAM =
  'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const NS_UDT = 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100';
const NS_QDT = 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100';

/**
 * Serializes an Invoice to a CII XML string targeting XRechnung 3.0 (CIUS CII).
 *
 * Key difference from the generic serializeToXml() path:
 * ExchangedDocumentContext contains BOTH context parameter elements — in the
 * KoSIT-specified order:
 *   1. BusinessProcessSpecifiedDocumentContextParameter (Peppol billing URN)
 *   2. GuidelineSpecifiedDocumentContextParameter (XRechnung 3.0 CIUS URN)
 *
 * The generic cii.ts path emits only GuidelineSpecifiedDocumentContextParameter,
 * which is correct for all ZUGFeRD/Factur-X profiles but not for XRechnung CII.
 *
 * BuyerReference (BT-10): MANDATORY per BR-DE-15. When invoice.header.buyerReference
 * is absent a fallback string is emitted ('Leitweg-Id nicht angegeben') so that
 * the document remains formally valid while making the gap explicit.
 *
 * Security: all string values pass through xmlbuilder2's .ele()/.txt() pipeline
 * which auto-escapes <, >, &, ", '. No raw string interpolation. (T-03W1B-01)
 *
 * @param invoice  The invoice to serialize.
 * @returns        Pretty-printed UTF-8 XML string.
 */
export function serializeCiiXrechnung(invoice: Invoice): string {
  // 1. Document root with all four CII namespace declarations.
  const doc = create({ version: '1.0', encoding: 'UTF-8' });
  const root = doc.ele(NS_RSM, 'rsm:CrossIndustryInvoice', {
    'xmlns:rsm': NS_RSM,
    'xmlns:ram': NS_RAM,
    'xmlns:udt': NS_UDT,
    'xmlns:qdt': NS_QDT,
  });

  // 2. ExchangedDocumentContext — XRechnung requires BOTH context parameters.
  //    BusinessProcess element comes FIRST (KoSIT test file order).
  //    Do NOT call buildExchangedDocumentContext() — it only emits Guideline.
  const ctx = root.ele(NS_RSM, 'rsm:ExchangedDocumentContext');
  ctx
    .ele(NS_RAM, 'ram:BusinessProcessSpecifiedDocumentContextParameter')
    .ele(NS_RAM, 'ram:ID')
    .txt(UBL_PROFILE_ID);
  ctx
    .ele(NS_RAM, 'ram:GuidelineSpecifiedDocumentContextParameter')
    .ele(NS_RAM, 'ram:ID')
    .txt(PROFILE_URNS[ZugferdProfile.XRECHNUNG]);

  // 3. ExchangedDocument — invoice header
  buildExchangedDocument(root, invoice.header);

  // 4. SupplyChainTradeTransaction — core payload
  const trx = root.ele(NS_RSM, 'rsm:SupplyChainTradeTransaction');

  // 4a. Line items (XRechnung inherits EN16931 structure — always includes lines)
  for (const item of invoice.lines ?? []) {
    buildLineItem(trx, item, ZugferdProfile.XRECHNUNG);
  }

  // 4b. ApplicableHeaderTradeAgreement — parties & references
  const agreement = trx.ele(NS_RAM, 'ram:ApplicableHeaderTradeAgreement');

  // BT-10 BuyerReference — MANDATORY per BR-DE-15.
  // Emit fallback when absent so the document remains formally valid.
  const buyerRef = invoice.header.buyerReference ?? 'Leitweg-Id nicht angegeben';
  agreement.ele(NS_RAM, 'ram:BuyerReference').txt(buyerRef);

  if (invoice.seller) {
    buildTradeParty(agreement, 'SellerTradeParty', invoice.seller, ZugferdProfile.XRECHNUNG);
  }
  if (invoice.buyer) {
    buildTradeParty(agreement, 'BuyerTradeParty', invoice.buyer, ZugferdProfile.XRECHNUNG);
  }

  if (invoice.header.purchaseOrderRef) {
    agreement
      .ele(NS_RAM, 'ram:BuyerOrderReferencedDocument')
      .ele(NS_RAM, 'ram:IssuerAssignedID')
      .txt(invoice.header.purchaseOrderRef);
  }

  // 4c. ApplicableHeaderTradeDelivery
  const delivery = trx.ele(NS_RAM, 'ram:ApplicableHeaderTradeDelivery');
  if (invoice.header.deliveryDate) {
    const deliveryYyyymmdd = invoice.header.deliveryDate
      .toISOString()
      .slice(0, 10)
      .replace(/-/g, '');
    delivery
      .ele(NS_RAM, 'ram:ActualDeliverySupplyChainEvent')
      .ele(NS_RAM, 'ram:OccurrenceDateTime')
      .ele(NS_UDT, 'udt:DateTimeString', { format: '102' })
      .txt(deliveryYyyymmdd);
  }

  // 4d. ApplicableHeaderTradeSettlement — payment & totals
  const settlement = trx.ele(NS_RAM, 'ram:ApplicableHeaderTradeSettlement');

  if (invoice.header.currency) {
    settlement.ele(NS_RAM, 'ram:InvoiceCurrencyCode').txt(invoice.header.currency);
  }

  if (invoice.header.taxCurrency) {
    settlement.ele(NS_RAM, 'ram:TaxCurrencyCode').txt(invoice.header.taxCurrency);
  }

  // Payment means
  if (invoice.paymentMeans) {
    buildPaymentMeans(settlement, invoice.paymentMeans, ZugferdProfile.XRECHNUNG);
  }

  // VAT breakdown — CII HeaderTradeSettlementType requires ApplicableTradeTax*
  // BEFORE SpecifiedTradeAllowanceCharge* (per the Factur-X 1.08 RAM XSD; the
  // EN16931 schema XRechnung validates against enforces the same sequence).
  for (const tax of invoice.taxBreakdowns ?? []) {
    buildTaxBreakdown(settlement, tax);
  }

  // Document-level allowances/charges — emitted AFTER ApplicableTradeTax.
  for (const allowance of invoice.allowances ?? []) {
    buildDocumentAllowanceCharge(settlement, allowance, false);
  }
  for (const charge of invoice.charges ?? []) {
    buildDocumentAllowanceCharge(settlement, charge, true);
  }

  // Payment terms
  if (invoice.paymentTerms) {
    const terms = settlement.ele(NS_RAM, 'ram:SpecifiedTradePaymentTerms');
    if (invoice.paymentTerms.description) {
      terms.ele(NS_RAM, 'ram:Description').txt(invoice.paymentTerms.description);
    }
    if (invoice.paymentTerms.dueDate) {
      const dueYyyymmdd = invoice.paymentTerms.dueDate
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, '');
      terms
        .ele(NS_RAM, 'ram:DueDateDateTime')
        .ele(NS_UDT, 'udt:DateTimeString', { format: '102' })
        .txt(dueYyyymmdd);
    }
  }

  // Monetary summation — computed from line items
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
  buildMonetarySummation(settlement, totals, ZugferdProfile.XRECHNUNG, invoice.header.currency);

  return doc.end({ prettyPrint: true });
}
