/**
 * Tests for src/parser/sections/parties.ts
 *
 * Strategy: construct plain JS objects matching fast-xml-parser output
 * (removeNSPrefix:true, parseTagValue:false, attributeNamePrefix:'@_') for unit
 * tests; add one integration test that parses real XML through CII_PARSER to
 * verify the full path map.
 */
import { describe, it, expect } from 'vitest';
import { parseParties } from '../../../src/parser/sections/parties.js';
import { CII_PARSER } from '../../../src/parser/shared.js';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers — build minimal parsed-CII node objects
// ─────────────────────────────────────────────────────────────────────────────

function makeAddress(overrides: Record<string, unknown> = {}) {
  return {
    PostcodeCode: '10117',
    LineOne: 'Musterstrasse 1',
    CityName: 'Berlin',
    CountryID: 'DE',
    ...overrides,
  };
}

function makeParty(name: string, overrides: Record<string, unknown> = {}) {
  return {
    Name: name,
    PostalTradeAddress: makeAddress(),
    ...overrides,
  };
}

function makeAgreement(overrides: Record<string, unknown> = {}) {
  return {
    SellerTradeParty: makeParty('Seller GmbH'),
    BuyerTradeParty: makeParty('Buyer AG'),
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Core fields
// ─────────────────────────────────────────────────────────────────────────────

describe('parseParties — core fields', () => {
  it('parses seller and buyer names', () => {
    const { seller, buyer } = parseParties(makeAgreement());
    expect(seller.name).toBe('Seller GmbH');
    expect(buyer.name).toBe('Buyer AG');
  });

  it('parses required address fields', () => {
    const { seller } = parseParties(makeAgreement());
    expect(seller.address.zip).toBe('10117');
    expect(seller.address.street).toBe('Musterstrasse 1');
    expect(seller.address.city).toBe('Berlin');
    expect(seller.address.countryCode).toBe('DE');
  });

  it('leaves optional address fields absent when not in XML', () => {
    const { seller } = parseParties(makeAgreement());
    expect(seller.address.additionalStreet).toBeUndefined();
    expect(seller.address.countrySubdivision).toBeUndefined();
  });

  it('parses additionalStreet (LineTwo)', () => {
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          PostalTradeAddress: makeAddress({ LineTwo: 'Suite 5' }),
        }),
      }),
    );
    expect(seller.address.additionalStreet).toBe('Suite 5');
  });

  it('parses countrySubdivision (CountrySubDivisionName)', () => {
    const { buyer } = parseParties(
      makeAgreement({
        BuyerTradeParty: makeParty('Buyer AG', {
          PostalTradeAddress: makeAddress({ CountrySubDivisionName: 'Bavaria' }),
        }),
      }),
    );
    expect(buyer.address.countrySubdivision).toBe('Bavaria');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// VAT / legal registration
// ─────────────────────────────────────────────────────────────────────────────

describe('parseParties — VAT and legal registration', () => {
  it('parses vatId from SpecifiedTaxRegistration with schemeID=VA', () => {
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          SpecifiedTaxRegistration: { ID: { '#text': 'DE111111125', '@_schemeID': 'VA' } },
        }),
      }),
    );
    expect(seller.vatId).toBe('DE111111125');
  });

  it('leaves vatId undefined for non-VA schemeID', () => {
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          SpecifiedTaxRegistration: { ID: { '#text': 'DE111111125', '@_schemeID': 'FC' } },
        }),
      }),
    );
    expect(seller.vatId).toBeUndefined();
  });

  it('leaves vatId undefined when SpecifiedTaxRegistration absent', () => {
    const { seller } = parseParties(makeAgreement());
    expect(seller.vatId).toBeUndefined();
  });

  it('parses legalRegistrationId and scheme', () => {
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          SpecifiedLegalOrganization: {
            ID: { '#text': 'HRB-100001', '@_schemeID': '0002' },
          },
        }),
      }),
    );
    expect(seller.legalRegistrationId).toBe('HRB-100001');
    expect(seller.legalRegistrationScheme).toBe('0002');
  });

  it('parses legalRegistrationId with empty schemeID as undefined scheme', () => {
    // Serializer emits schemeID="" when legalRegistrationScheme is undefined.
    // getAttr returns undefined for empty string — round-trip stable.
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          SpecifiedLegalOrganization: {
            ID: { '#text': 'HRB-12345', '@_schemeID': '' },
          },
        }),
      }),
    );
    expect(seller.legalRegistrationId).toBe('HRB-12345');
    expect(seller.legalRegistrationScheme).toBeUndefined();
  });

  it('leaves legalRegistrationId undefined when SpecifiedLegalOrganization absent', () => {
    const { seller } = parseParties(makeAgreement());
    expect(seller.legalRegistrationId).toBeUndefined();
    expect(seller.legalRegistrationScheme).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Contact
// ─────────────────────────────────────────────────────────────────────────────

describe('parseParties — contact', () => {
  it('parses contact with all three fields', () => {
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          DefinedTradeContact: {
            PersonName: 'Max Muster',
            TelephoneUniversalCommunication: { CompleteNumber: '+49 30 123456' },
            EmailURIUniversalCommunication: { URIID: 'max@example.com' },
          },
        }),
      }),
    );
    expect(seller.contact?.name).toBe('Max Muster');
    expect(seller.contact?.phone).toBe('+49 30 123456');
    expect(seller.contact?.email).toBe('max@example.com');
  });

  it('parses contact with email only', () => {
    const { seller } = parseParties(
      makeAgreement({
        SellerTradeParty: makeParty('Seller GmbH', {
          DefinedTradeContact: {
            EmailURIUniversalCommunication: { URIID: 'info@example.com' },
          },
        }),
      }),
    );
    expect(seller.contact?.email).toBe('info@example.com');
    expect(seller.contact?.name).toBeUndefined();
    expect(seller.contact?.phone).toBeUndefined();
  });

  it('leaves contact undefined when DefinedTradeContact absent', () => {
    const { seller } = parseParties(makeAgreement());
    expect(seller.contact).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Header reference fields
// ─────────────────────────────────────────────────────────────────────────────

describe('parseParties — buyerReference and purchaseOrderRef', () => {
  it('parses buyerReference', () => {
    const result = parseParties(makeAgreement({ BuyerReference: '04011000-12345-34' }));
    expect(result.buyerReference).toBe('04011000-12345-34');
  });

  it('leaves buyerReference undefined when absent', () => {
    expect(parseParties(makeAgreement()).buyerReference).toBeUndefined();
  });

  it('parses purchaseOrderRef from BuyerOrderReferencedDocument.IssuerAssignedID', () => {
    const result = parseParties(
      makeAgreement({ BuyerOrderReferencedDocument: { IssuerAssignedID: 'PO-2026-001' } }),
    );
    expect(result.purchaseOrderRef).toBe('PO-2026-001');
  });

  it('leaves purchaseOrderRef undefined when absent', () => {
    expect(parseParties(makeAgreement()).purchaseOrderRef).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Error handling
// ─────────────────────────────────────────────────────────────────────────────

describe('parseParties — error handling', () => {
  it('throws when agreement is null', () => {
    expect(() => parseParties(null)).toThrow(/ApplicableHeaderTradeAgreement/);
  });

  it('throws when agreement is a string (not an object)', () => {
    expect(() => parseParties('bad')).toThrow(/ApplicableHeaderTradeAgreement/);
  });

  it('throws when SellerTradeParty is missing', () => {
    expect(() =>
      parseParties({ BuyerTradeParty: makeParty('Buyer AG') }),
    ).toThrow(/SellerTradeParty/);
  });

  it('throws when BuyerTradeParty is missing', () => {
    expect(() =>
      parseParties({ SellerTradeParty: makeParty('Seller GmbH') }),
    ).toThrow(/BuyerTradeParty/);
  });

  it('throws when seller Name is absent', () => {
    expect(() =>
      parseParties(
        makeAgreement({ SellerTradeParty: { PostalTradeAddress: makeAddress() } }),
      ),
    ).toThrow(/Name/);
  });

  it('throws when seller PostalTradeAddress is absent', () => {
    expect(() =>
      parseParties(makeAgreement({ SellerTradeParty: { Name: 'Seller' } })),
    ).toThrow(/PostalTradeAddress/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Integration — parse real CII XML through CII_PARSER
// ─────────────────────────────────────────────────────────────────────────────

describe('parseParties — integration via CII_PARSER', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>04011000-12345-34</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Muster Software GmbH</ram:Name>
        <ram:SpecifiedLegalOrganization>
          <ram:ID schemeID="0002">HRB-100001</ram:ID>
        </ram:SpecifiedLegalOrganization>
        <ram:DefinedTradeContact>
          <ram:PersonName>Max Muster</ram:PersonName>
          <ram:TelephoneUniversalCommunication>
            <ram:CompleteNumber>+49 30 123456</ram:CompleteNumber>
          </ram:TelephoneUniversalCommunication>
          <ram:EmailURIUniversalCommunication>
            <ram:URIID>max@example.com</ram:URIID>
          </ram:EmailURIUniversalCommunication>
        </ram:DefinedTradeContact>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>10117</ram:PostcodeCode>
          <ram:LineOne>Musterstrasse 1</ram:LineOne>
          <ram:CityName>Berlin</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">DE111111125</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Hotel Beispiel GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>80333</ram:PostcodeCode>
          <ram:LineOne>Hotelstrasse 15</ram:LineOne>
          <ram:LineTwo>Suite 100</ram:LineTwo>
          <ram:CityName>Muenchen</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
          <ram:CountrySubDivisionName>Bavaria</ram:CountrySubDivisionName>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">DE123456789</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument>
        <ram:IssuerAssignedID>PO-2026-001</ram:IssuerAssignedID>
      </ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  it('parses all fields from real CII XML via CII_PARSER', () => {
    const parsed = CII_PARSER.parse(xml) as Record<string, unknown>;
    const root = (parsed['CrossIndustryInvoice'] as Record<string, unknown>);
    const trx = root['SupplyChainTradeTransaction'] as Record<string, unknown>;
    const agreement = trx['ApplicableHeaderTradeAgreement'];

    const result = parseParties(agreement);

    // seller
    expect(result.seller.name).toBe('Muster Software GmbH');
    expect(result.seller.vatId).toBe('DE111111125');
    expect(result.seller.legalRegistrationId).toBe('HRB-100001');
    expect(result.seller.legalRegistrationScheme).toBe('0002');
    expect(result.seller.contact?.name).toBe('Max Muster');
    expect(result.seller.contact?.phone).toBe('+49 30 123456');
    expect(result.seller.contact?.email).toBe('max@example.com');
    expect(result.seller.address.zip).toBe('10117');
    expect(result.seller.address.street).toBe('Musterstrasse 1');
    expect(result.seller.address.city).toBe('Berlin');
    expect(result.seller.address.countryCode).toBe('DE');
    expect(result.seller.address.additionalStreet).toBeUndefined();

    // buyer
    expect(result.buyer.name).toBe('Hotel Beispiel GmbH');
    expect(result.buyer.vatId).toBe('DE123456789');
    expect(result.buyer.address.zip).toBe('80333');
    expect(result.buyer.address.additionalStreet).toBe('Suite 100');
    expect(result.buyer.address.countrySubdivision).toBe('Bavaria');

    // refs
    expect(result.buyerReference).toBe('04011000-12345-34');
    expect(result.purchaseOrderRef).toBe('PO-2026-001');
  });
});
