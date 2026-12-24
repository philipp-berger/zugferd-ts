/**
 * Parties section parser — inverts buildTradeParty from src/serializer/cii-sections.ts.
 *
 * Parses the ApplicableHeaderTradeAgreement node (after removeNSPrefix) into
 * typed seller/buyer TradeParty objects plus the associated header reference fields.
 *
 * Read-path map:
 *   ApplicableHeaderTradeAgreement.SellerTradeParty → seller
 *   ApplicableHeaderTradeAgreement.BuyerTradeParty  → buyer
 *   ApplicableHeaderTradeAgreement.BuyerReference   → buyerReference (optional)
 *   ApplicableHeaderTradeAgreement.BuyerOrderReferencedDocument.IssuerAssignedID → purchaseOrderRef (optional)
 */
import type { TradeParty, PostalAddress, Contact } from '../../model/party.js';
import { getText, getAttr, type CiiNode } from '../shared.js';

/** Result of {@link parseParties}. */
export interface PartiesResult {
  /** BG-4 Seller trade party. */
  seller: TradeParty;
  /** BG-7 Buyer trade party. */
  buyer: TradeParty;
  /** BT-10 Buyer reference (Leitweg-ID for XRechnung). */
  buyerReference?: string;
  /** BT-13 Purchase order reference. */
  purchaseOrderRef?: string;
}

/**
 * Parse a CII TradeParty node (SellerTradeParty or BuyerTradeParty).
 *
 * @param node - The parsed trade party element (removeNSPrefix applied).
 * @param role - Human-readable role for error messages (e.g. 'SellerTradeParty').
 * @throws When required fields (Name, PostalTradeAddress) are absent.
 */
function parseTradeParty(node: CiiNode, role: string): TradeParty {
  if (node === undefined || node === null || typeof node !== 'object') {
    throw new Error(`${role} node is missing or invalid`);
  }

  // ── Required: Name ──────────────────────────────────────────────────────────
  const name = getText(node.Name);
  if (!name) throw new Error(`${role}.Name is required`);

  // ── Optional: SpecifiedLegalOrganization ────────────────────────────────────
  // Serializer: legalOrg.ele(ram:ID, { schemeID: party.legalRegistrationScheme ?? '' })
  // Parser:     getText → ID text;  getAttr → @_schemeID (empty string → undefined via getText)
  let legalRegistrationId: string | undefined;
  let legalRegistrationScheme: string | undefined;
  const legalOrg = node.SpecifiedLegalOrganization;
  if (legalOrg !== undefined && legalOrg !== null && typeof legalOrg === 'object') {
    legalRegistrationId = getText(legalOrg.ID);
    legalRegistrationScheme = getAttr(legalOrg.ID, 'schemeID');
  }

  // ── Optional: DefinedTradeContact ───────────────────────────────────────────
  let contact: Contact | undefined;
  const contactNode = node.DefinedTradeContact;
  if (contactNode !== undefined && contactNode !== null && typeof contactNode === 'object') {
    const cName = getText(contactNode.PersonName);
    const cPhone = getText(contactNode.TelephoneUniversalCommunication?.CompleteNumber);
    const cEmail = getText(contactNode.EmailURIUniversalCommunication?.URIID);
    if (cName !== undefined || cPhone !== undefined || cEmail !== undefined) {
      contact = {
        ...(cName !== undefined && { name: cName }),
        ...(cPhone !== undefined && { phone: cPhone }),
        ...(cEmail !== undefined && { email: cEmail }),
      };
    }
  }

  // ── Required: PostalTradeAddress ────────────────────────────────────────────
  const addrNode = node.PostalTradeAddress;
  if (addrNode === undefined || addrNode === null || typeof addrNode !== 'object') {
    throw new Error(`${role}.PostalTradeAddress is required`);
  }

  const additionalStreet = getText(addrNode.LineTwo);
  const countrySubdivision = getText(addrNode.CountrySubDivisionName);

  const address: PostalAddress = {
    zip: getText(addrNode.PostcodeCode) ?? '',
    street: getText(addrNode.LineOne) ?? '',
    city: getText(addrNode.CityName) ?? '',
    countryCode: getText(addrNode.CountryID) ?? '',
    ...(additionalStreet !== undefined && { additionalStreet }),
    ...(countrySubdivision !== undefined && { countrySubdivision }),
  };

  // ── Optional: URIUniversalCommunication (BT-34/BT-35 electronic address) ────
  // Serializer: ele(ram:URIID, { schemeID }).txt(value) — schemeID always set.
  let electronicAddress: { value: string; scheme?: string } | undefined;
  const uriComm = node.URIUniversalCommunication;
  if (uriComm !== undefined && uriComm !== null && typeof uriComm === 'object') {
    const uriValue = getText(uriComm.URIID);
    if (uriValue !== undefined) {
      const uriScheme = getAttr(uriComm.URIID, 'schemeID');
      electronicAddress = {
        value: uriValue,
        ...(uriScheme !== undefined && { scheme: uriScheme }),
      };
    }
  }

  // ── Optional: SpecifiedTaxRegistration (schemeID="VA" → VAT ID) ─────────────
  // The serializer always emits schemeID="VA"; non-VA registrations are not modelled.
  let vatId: string | undefined;
  const taxReg = node.SpecifiedTaxRegistration;
  if (taxReg !== undefined && taxReg !== null && typeof taxReg === 'object') {
    if (getAttr(taxReg.ID, 'schemeID') === 'VA') {
      vatId = getText(taxReg.ID);
    }
  }

  return {
    name,
    address,
    ...(vatId !== undefined && { vatId }),
    ...(legalRegistrationId !== undefined && { legalRegistrationId }),
    ...(legalRegistrationScheme !== undefined && { legalRegistrationScheme }),
    ...(contact !== undefined && { contact }),
    ...(electronicAddress !== undefined && { electronicAddress }),
  };
}

/**
 * Parse `ApplicableHeaderTradeAgreement` into typed seller/buyer parties and
 * associated header reference fields.
 *
 * @param agreement - The parsed `ApplicableHeaderTradeAgreement` CII node
 *                    (fast-xml-parser output with `removeNSPrefix: true`).
 */
export function parseParties(agreement: CiiNode): PartiesResult {
  if (agreement === undefined || agreement === null || typeof agreement !== 'object') {
    throw new Error('ApplicableHeaderTradeAgreement node is missing or invalid');
  }

  const seller = parseTradeParty(agreement.SellerTradeParty, 'SellerTradeParty');
  const buyer = parseTradeParty(agreement.BuyerTradeParty, 'BuyerTradeParty');

  const buyerReference = getText(agreement.BuyerReference);
  const purchaseOrderRef = getText(
    agreement.BuyerOrderReferencedDocument?.IssuerAssignedID,
  );

  return {
    seller,
    buyer,
    ...(buyerReference !== undefined && { buyerReference }),
    ...(purchaseOrderRef !== undefined && { purchaseOrderRef }),
  };
}
