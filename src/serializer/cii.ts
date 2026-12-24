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
export { PROFILE_URNS } from './profile-urns.js';
import { PROFILE_URNS } from './profile-urns.js';

// ---------------------------------------------------------------------------
// CII namespace URIs — fixed for all ZUGFeRD 2.x / Factur-X profiles.
// ---------------------------------------------------------------------------
const NS_RSM = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const NS_RAM =
  'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const NS_UDT = 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100';
const NS_QDT = 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100';

// ---------------------------------------------------------------------------
// Profile field gates
// ---------------------------------------------------------------------------

/** BASIC, EN16931, EXTENDED, XRECHNUNG include line items. MINIMUM and BASICWL do not. */
function includesLines(profile: ZugferdProfile): boolean {
  return (
    profile !== ZugferdProfile.MINIMUM && profile !== ZugferdProfile.BASICWL
  );
}

/** All profiles except MINIMUM include VAT breakdown. */
function includesTaxBreakdown(profile: ZugferdProfile): boolean {
  return profile !== ZugferdProfile.MINIMUM;
}

/** All profiles except MINIMUM include payment details. */
function includesPaymentDetails(profile: ZugferdProfile): boolean {
  return profile !== ZugferdProfile.MINIMUM;
}

/** BASIC, EN16931, EXTENDED, XRECHNUNG include document-level allowances/charges. */
function includesDocAllowanceCharges(profile: ZugferdProfile): boolean {
  return (
    profile === ZugferdProfile.BASIC ||
    profile === ZugferdProfile.EN16931 ||
    profile === ZugferdProfile.EXTENDED ||
    profile === ZugferdProfile.XRECHNUNG
  );
}

// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

/**
 * Serializes an Invoice to a CII (UN/CEFACT Cross Industry Invoice) XML string.
 *
 * Profile-parameterized — the same Invoice object produces different XML for
 * each ZUGFeRD/Factur-X profile:
 *   MINIMUM    — envelope + totals only (no VAT breakdown, no line items)
 *   BASICWL    — adds VAT breakdown; still no line items
 *   BASIC      — adds line items
 *   EN16931    — full EN16931 field set (recommended for German B2B)
 *   EXTENDED   — EN16931 + sub-line items + document-level allowances/charges
 *   XRECHNUNG  — XRechnung 3.0 CIUS CII (German B2G, XML-only, BuyerReference mandatory)
 *
 * Security: all string values pass through xmlbuilder2's .ele()/.txt() pipeline
 * which auto-escapes <, >, &, ", '. No raw string interpolation. (T-03-01)
 *
 * @param invoice  The invoice object to serialize.
 * @param profile  The ZUGFeRD/Factur-X profile to target.
 * @returns        Pretty-printed UTF-8 XML string.
 */
export function serializeToXml(invoice: Invoice, profile: ZugferdProfile): string {
  // 1. Create document root with all four CII namespace declarations.
  //    Namespaces declared ONLY here — child builders inherit via parent context.
  const doc = create({ version: '1.0', encoding: 'UTF-8' });
  const root = doc.ele(NS_RSM, 'rsm:CrossIndustryInvoice', {
    'xmlns:rsm': NS_RSM,
    'xmlns:ram': NS_RAM,
    'xmlns:udt': NS_UDT,
    'xmlns:qdt': NS_QDT,
  });

  // 2. ExchangedDocumentContext — profile declaration
  root
    .ele(NS_RSM, 'rsm:ExchangedDocumentContext')
    .ele(NS_RAM, 'ram:GuidelineSpecifiedDocumentContextParameter')
    .ele(NS_RAM, 'ram:ID')
    .txt(PROFILE_URNS[profile]);

  // 3. ExchangedDocument — invoice header
  buildExchangedDocument(root, invoice.header);

  // 4. SupplyChainTradeTransaction — core payload
  const trx = root.ele(NS_RSM, 'rsm:SupplyChainTradeTransaction');

  // 4a. Line items (BASIC+ only)
  if (includesLines(profile)) {
    for (const item of invoice.lines ?? []) {
      buildLineItem(trx, item, profile);
    }
  }

  // 4b. ApplicableHeaderTradeAgreement — parties & references
  const agreement = trx.ele(NS_RAM, 'ram:ApplicableHeaderTradeAgreement');

  // BT-10 BuyerReference — optional for EN16931 and below;
  // MANDATORY (BR-DE-15) for XRechnung. Emit a fallback when profile is
  // XRECHNUNG and the model omits buyerReference (e.g. private-sector invoices
  // where no Leitweg-ID is assigned). Real Leitweg-IDs should be supplied via
  // header.buyerReference.
  const buyerRef =
    invoice.header.buyerReference ??
    (profile === ZugferdProfile.XRECHNUNG ? 'Leitweg-Id nicht angegeben' : undefined);
  if (buyerRef) {
    agreement.ele(NS_RAM, 'ram:BuyerReference').txt(buyerRef);
  }

  if (invoice.seller) {
    buildTradeParty(agreement, 'SellerTradeParty', invoice.seller, profile);
  }
  if (invoice.buyer) {
    buildTradeParty(agreement, 'BuyerTradeParty', invoice.buyer, profile);
  }

  if (invoice.header.purchaseOrderRef) {
    agreement
      .ele(NS_RAM, 'ram:BuyerOrderReferencedDocument')
      .ele(NS_RAM, 'ram:IssuerAssignedID')
      .txt(invoice.header.purchaseOrderRef);
  }

  // 4c. ApplicableHeaderTradeDelivery — required element for EN16931+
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

  // Payment means (BASICWL+)
  if (includesPaymentDetails(profile) && invoice.paymentMeans) {
    buildPaymentMeans(settlement, invoice.paymentMeans, profile);
  }

  // VAT breakdown (BASICWL+).
  // CII HeaderTradeSettlementType sequence requires ApplicableTradeTax* BEFORE
  // SpecifiedTradeAllowanceCharge* (verified against the Factur-X 1.08 RAM XSD
  // for every profile).
  if (includesTaxBreakdown(profile)) {
    for (const tax of invoice.taxBreakdowns ?? []) {
      buildTaxBreakdown(settlement, tax);
    }
  }

  // Document-level allowances/charges (BASIC+) — emitted AFTER ApplicableTradeTax.
  if (includesDocAllowanceCharges(profile)) {
    for (const allowance of invoice.allowances ?? []) {
      buildDocumentAllowanceCharge(settlement, allowance, false);
    }
    for (const charge of invoice.charges ?? []) {
      buildDocumentAllowanceCharge(settlement, charge, true);
    }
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

  // Monetary summation — computed from line items, never from caller-supplied totals
  // Map Item[] to LineInput[] (computeTotals needs vatRatePercent at top level)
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
  buildMonetarySummation(settlement, totals, profile, invoice.header.currency);

  return doc.end({ prettyPrint: true });
}
