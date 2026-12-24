/**
 * CII line-item section parser.
 *
 * Inverts `buildLineItem` + `buildSubLineItem` from
 * `src/serializer/cii-sections.ts`.  Receives the
 * `SupplyChainTradeTransaction` node (after `removeNSPrefix: true`) and
 * returns the fully typed `Item[]` for the invoice model.
 *
 * EXTENDED sub-line items are NOT nested in the XML — the CII
 * `SupplyChainTradeLineItemType` forbids a line inside a line. They are
 * emitted as SIBLING top-level `IncludedSupplyChainTradeLineItem` elements
 * that reference their parent via `AssociatedDocumentLineDocument/ParentLineID`.
 * `parseLines` therefore reads every top-level line, then re-attaches each
 * line carrying a `ParentLineID` to its parent's `subItems` array.
 *
 * Note: `ApplicableTradeTax` is in `ARRAY_TAGS` (shared.ts), so
 * `settlement.ApplicableTradeTax` is always an array — access via `[0]`.
 */

import type { Item, Product, SubLineItem } from '../../model/item.js';
import type { TaxCategoryCode } from '../../model/tax.js';
import { ZugferdProfile } from '../../model/invoice.js';
import { type CiiNode, getText, getAttr, parseDecimal, asArray } from '../shared.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse line items from the `SupplyChainTradeTransaction` node.
 *
 * Returns an empty array for profiles that omit line items (MINIMUM,
 * BASICWL) — the `isArray` guarantee means a missing element returns `[]`
 * via `asArray`.
 *
 * @param trx     The `SupplyChainTradeTransaction` CII node.
 * @param profile The detected ZUGFeRD profile — controls sub-line parsing.
 */
export function parseLines(trx: CiiNode, profile: ZugferdProfile): Item[] {
  const rawLines = asArray<CiiNode>(trx?.IncludedSupplyChainTradeLineItem);

  // EXTENDED sub-lines are sibling top-level lines linked via ParentLineID.
  // Split parents from sub-lines, then attach sub-lines to their parent.
  if (profile === ZugferdProfile.EXTENDED) {
    const parents: Item[] = [];
    const byId = new Map<string, Item>();
    const subRaw: CiiNode[] = [];
    for (const line of rawLines) {
      const parentLineId = getText(line.AssociatedDocumentLineDocument?.ParentLineID);
      if (parentLineId !== undefined) {
        subRaw.push(line);
      } else {
        const item = parseSingleLine(line);
        parents.push(item);
        byId.set(item.id, item);
      }
    }
    for (const sub of subRaw) {
      const parentLineId = getText(sub.AssociatedDocumentLineDocument?.ParentLineID)!;
      const parent = byId.get(parentLineId);
      if (!parent) {
        throw new Error(
          `Sub-line references unknown ParentLineID '${parentLineId}'`,
        );
      }
      (parent.subItems ??= []).push(parseSubLine(parentLineId, sub));
    }
    return parents;
  }

  return rawLines.map((line) => parseSingleLine(line));
}

// ---------------------------------------------------------------------------
// Line item
// ---------------------------------------------------------------------------

function parseSingleLine(line: CiiNode): Item {
  // ---- identity -----------------------------------------------------------
  const docLine = line.AssociatedDocumentLineDocument;
  const id = getText(docLine?.LineID);
  if (!id) throw new Error('Line item missing LineID');

  // ---- product ------------------------------------------------------------
  const productNode = line.SpecifiedTradeProduct;
  const name = getText(productNode?.Name);
  if (!name) throw new Error(`Line ${id}: missing product Name`);

  const description = getText(productNode?.Description);

  // ---- price --------------------------------------------------------------
  const agreement = line.SpecifiedLineTradeAgreement;
  const chargeAmount = agreement?.NetPriceProductTradePrice?.ChargeAmount;
  const unitPrice = parseDecimal(chargeAmount);
  if (!unitPrice) throw new Error(`Line ${id}: missing ChargeAmount (unit price)`);

  // ---- quantity + unitCode ------------------------------------------------
  const delivery = line.SpecifiedLineTradeDelivery;
  const billedQty = delivery?.BilledQuantity;
  const quantity = parseDecimal(billedQty);
  if (!quantity) throw new Error(`Line ${id}: missing BilledQuantity`);
  const unitCode = getAttr(billedQty, 'unitCode');
  if (!unitCode) throw new Error(`Line ${id}: missing BilledQuantity/@unitCode`);

  // ---- VAT (ApplicableTradeTax is forced to array by isArray) -------------
  const settlement = line.SpecifiedLineTradeSettlement;
  const lineTaxArr = asArray<CiiNode>(settlement?.ApplicableTradeTax);
  const lineTax = lineTaxArr[0];
  if (!lineTax) throw new Error(`Line ${id}: missing ApplicableTradeTax`);

  const vatCategoryCodeStr = getText(lineTax.CategoryCode);
  if (!vatCategoryCodeStr) throw new Error(`Line ${id}: missing VAT CategoryCode`);
  const vatCategoryCode = vatCategoryCodeStr as TaxCategoryCode;

  const vatRatePercent = parseDecimal(lineTax.RateApplicablePercent);
  if (!vatRatePercent) throw new Error(`Line ${id}: missing VAT RateApplicablePercent`);

  // ---- assemble -----------------------------------------------------------
  const product: Product = {
    name,
    unitCode,
    vatCategoryCode,
    vatRatePercent,
  };
  if (description !== undefined) {
    product.description = description;
  }

  const item: Item = { id, product, quantity, unitPrice };
  // Sub-line items (EXTENDED) are attached by parseLines from sibling lines.
  return item;
}

// ---------------------------------------------------------------------------
// Sub-line item (EXTENDED only)
// ---------------------------------------------------------------------------

function parseSubLine(parentId: string, sub: CiiNode): SubLineItem {
  const docLine = sub.AssociatedDocumentLineDocument;
  const subId = getText(docLine?.LineID);
  if (!subId) throw new Error(`Sub-line under ${parentId}: missing LineID`);

  const productNode = sub.SpecifiedTradeProduct;
  const name = getText(productNode?.Name);
  if (!name) throw new Error(`Sub-line ${subId}: missing product Name`);

  const agreement = sub.SpecifiedLineTradeAgreement;
  const chargeAmount = agreement?.NetPriceProductTradePrice?.ChargeAmount;
  const unitPrice = parseDecimal(chargeAmount);
  if (!unitPrice) throw new Error(`Sub-line ${subId}: missing ChargeAmount (unit price)`);

  const delivery = sub.SpecifiedLineTradeDelivery;
  const billedQty = delivery?.BilledQuantity;
  const quantity = parseDecimal(billedQty);
  if (!quantity) throw new Error(`Sub-line ${subId}: missing BilledQuantity`);
  const unitCode = getAttr(billedQty, 'unitCode');
  if (!unitCode) throw new Error(`Sub-line ${subId}: missing BilledQuantity/@unitCode`);

  const settlement = sub.SpecifiedLineTradeSettlement;
  const subTaxArr = asArray<CiiNode>(settlement?.ApplicableTradeTax);
  const subTax = subTaxArr[0];
  if (!subTax) throw new Error(`Sub-line ${subId}: missing ApplicableTradeTax`);

  const vatCategoryCodeStr = getText(subTax.CategoryCode);
  if (!vatCategoryCodeStr) throw new Error(`Sub-line ${subId}: missing VAT CategoryCode`);
  const vatCategoryCode = vatCategoryCodeStr as TaxCategoryCode;

  const vatRatePercent = parseDecimal(subTax.RateApplicablePercent);
  if (!vatRatePercent) throw new Error(`Sub-line ${subId}: missing VAT RateApplicablePercent`);

  return {
    id: subId,
    product: { name, unitCode, vatCategoryCode, vatRatePercent },
    quantity,
    unitPrice,
  };
}
