/**
 * CII (UN/CEFACT) XML parser — entry point.
 *
 * Inverts `src/serializer/cii.ts`: takes a CII XML string for any
 * ZUGFeRD/Factur-X profile and reconstructs the typed {@link Invoice}.
 * Profile is auto-detected from the GuidelineID URN (PARSE-03).
 *
 * The heavy lifting lives in independent section parsers under
 * `./sections/`; this module parses the XML once, detects the profile,
 * and composes their slices into the final Invoice.
 */
import type { Invoice } from '../model/invoice.js';
import { ZugferdProfile } from '../model/invoice.js';
import { reverseProfileUrn } from '../serializer/profile-urns.js';
import { CII_PARSER, getText, type CiiNode } from './shared.js';
import { parseHeader } from './sections/header.js';
import { parseParties } from './sections/parties.js';
import { parseLines } from './sections/lines.js';
import { parseSettlement } from './sections/settlement.js';

/** Parse the XML string into the CrossIndustryInvoice root node, throwing on malformed input. */
function parseRoot(xml: string): CiiNode {
  let parsed: CiiNode;
  try {
    parsed = CII_PARSER.parse(xml);
  } catch (e) {
    throw new Error(
      `CII parse: malformed XML — ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const cii = parsed?.CrossIndustryInvoice;
  if (cii === undefined || cii === null || typeof cii !== 'object') {
    throw new Error('CII parse: missing rsm:CrossIndustryInvoice root element');
  }
  return cii;
}

/** Resolve the GuidelineID URN from a parsed CII root to its {@link ZugferdProfile}. Throws on unknown URN. */
function detectProfileFromRoot(cii: CiiNode): ZugferdProfile {
  const urn = getText(
    cii.ExchangedDocumentContext?.GuidelineSpecifiedDocumentContextParameter?.ID,
  );
  if (urn === undefined) {
    throw new Error(
      'CII parse: missing GuidelineSpecifiedDocumentContextParameter/ID — cannot detect profile',
    );
  }
  return reverseProfileUrn(urn);
}

/**
 * Auto-detect the ZUGFeRD/Factur-X profile of a CII XML document from its
 * GuidelineID URN (PARSE-03). Throws on malformed XML or an unknown URN.
 */
export function detectProfile(xml: string): ZugferdProfile {
  return detectProfileFromRoot(parseRoot(xml));
}

/**
 * Parse a CII XML string into a typed {@link Invoice} (PARSE-01).
 *
 * The profile is auto-detected from the GuidelineID URN unless an explicit
 * `profile` override is supplied. Throws on malformed XML, a missing root,
 * or an unknown profile URN.
 */
export function parseCiiXml(xml: string, profile?: ZugferdProfile): Invoice {
  const cii = parseRoot(xml);
  const resolvedProfile = profile ?? detectProfileFromRoot(cii);

  const trx = cii.SupplyChainTradeTransaction;
  if (trx === undefined || trx === null || typeof trx !== 'object') {
    throw new Error('CII parse: missing SupplyChainTradeTransaction');
  }

  const header = parseHeader(cii);
  const parties = parseParties(trx.ApplicableHeaderTradeAgreement);
  const lines = parseLines(trx, resolvedProfile);
  const settlement = parseSettlement(trx.ApplicableHeaderTradeSettlement);

  const invoice: Invoice = {
    header,
    seller: parties.seller,
    buyer: parties.buyer,
    lines,
    taxBreakdowns: settlement.taxBreakdowns,
  };

  if (settlement.allowances.length > 0) invoice.allowances = settlement.allowances;
  if (settlement.charges.length > 0) invoice.charges = settlement.charges;
  if (settlement.paymentMeans) invoice.paymentMeans = settlement.paymentMeans;
  if (settlement.paymentTerms) invoice.paymentTerms = settlement.paymentTerms;

  return invoice;
}
