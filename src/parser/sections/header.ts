/**
 * Header section parser — inverts `buildExchangedDocument` and reads the
 * surrounding trade transaction context required for InvoiceHeader.
 *
 * Reads from (all under CrossIndustryInvoice):
 * - ExchangedDocument           → id, typeCode, issueDate, note
 * - SupplyChainTradeTransaction
 *   .ApplicableHeaderTradeAgreement  → buyerReference, purchaseOrderRef
 *   .ApplicableHeaderTradeDelivery   → deliveryDate (empty-element guard required)
 *   .ApplicableHeaderTradeSettlement → currency, taxCurrency
 */
import type { InvoiceHeader } from '../../model/invoice.js';
import { InvoiceType } from '../../model/invoice.js';
import { type CiiNode, getText, parseCiiDate } from '../shared.js';

/**
 * Parse InvoiceHeader from the `CrossIndustryInvoice` root node
 * (i.e. `CII_PARSER.parse(xml).CrossIndustryInvoice`).
 *
 * Throws on any missing required field so callers get a clear error
 * rather than a confusing undefined later.
 */
export function parseHeader(cii: CiiNode): InvoiceHeader {
  // ---- ExchangedDocument -----------------------------------------------
  const exchDoc = cii.ExchangedDocument;
  if (!exchDoc) throw new Error('CII parse: missing ExchangedDocument');

  const id = getText(exchDoc.ID);
  if (!id) throw new Error('CII parse: missing ExchangedDocument.ID');

  const typeCodeRaw = getText(exchDoc.TypeCode);
  if (!typeCodeRaw) throw new Error('CII parse: missing ExchangedDocument.TypeCode');
  if (!(Object.values(InvoiceType) as string[]).includes(typeCodeRaw)) {
    throw new Error(`CII parse: unknown ExchangedDocument.TypeCode "${typeCodeRaw}"`);
  }
  const typeCode = typeCodeRaw as InvoiceType;

  const issueDate = parseCiiDate(exchDoc.IssueDateTime);
  if (!issueDate) throw new Error('CII parse: missing or invalid ExchangedDocument.IssueDateTime');

  const note = getText(exchDoc.IncludedNote?.Content);

  // ---- SupplyChainTradeTransaction subtrees ----------------------------
  const trx = cii.SupplyChainTradeTransaction;
  if (!trx) throw new Error('CII parse: missing SupplyChainTradeTransaction');

  // TradeAgreement — buyerReference, purchaseOrderRef
  const agreement = trx.ApplicableHeaderTradeAgreement;
  const buyerReference = getText(agreement?.BuyerReference);
  const purchaseOrderRef = getText(
    agreement?.BuyerOrderReferencedDocument?.IssuerAssignedID,
  );

  // Delivery date — PITFALL: empty element <ApplicableHeaderTradeDelivery/>
  // parses as "" (empty string), NOT undefined or {}. Guard with typeof === 'object'.
  const deliveryRaw = trx.ApplicableHeaderTradeDelivery;
  const deliveryDate =
    deliveryRaw !== undefined &&
    deliveryRaw !== null &&
    typeof deliveryRaw === 'object'
      ? parseCiiDate(
          deliveryRaw.ActualDeliverySupplyChainEvent?.OccurrenceDateTime,
        )
      : undefined;

  // Settlement — currency, taxCurrency
  const settlement = trx.ApplicableHeaderTradeSettlement;
  const currency = getText(settlement?.InvoiceCurrencyCode);
  if (!currency) throw new Error('CII parse: missing InvoiceCurrencyCode');
  const taxCurrency = getText(settlement?.TaxCurrencyCode);

  // ---- Assemble (exactOptionalPropertyTypes — no undefined values) -----
  const header: InvoiceHeader = { id, typeCode, issueDate, currency };
  if (note !== undefined) header.note = note;
  if (buyerReference !== undefined) header.buyerReference = buyerReference;
  if (purchaseOrderRef !== undefined) header.purchaseOrderRef = purchaseOrderRef;
  if (deliveryDate !== undefined) header.deliveryDate = deliveryDate;
  if (taxCurrency !== undefined) header.taxCurrency = taxCurrency;

  return header;
}
