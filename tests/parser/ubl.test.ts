/**
 * Unit tests for parseUblXml — PARSE-02.
 *
 * Uses a static hand-authored fixture (tests/fixtures/ubl-parser-sample.xml)
 * that is independent of the Wave 1A serializer output. This ensures the
 * parser tests run in parallel with the serializer implementation.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseUblXml } from '../../src/parser/ubl.js';
import { InvoiceType } from '../../src/model/invoice.js';

const FIXTURE_PATH = join(import.meta.dirname, '../fixtures/ubl-parser-sample.xml');
const sampleXml = readFileSync(FIXTURE_PATH, 'utf-8');

describe('parseUblXml', () => {
  it('parses Invoice root and returns correct header fields', () => {
    const invoice = parseUblXml(sampleXml);
    expect(invoice.header.id).toBe('TEST-INVOICE-001');
    expect(invoice.header.typeCode).toBe(InvoiceType.INVOICE);
    expect(invoice.header.issueDate).toBeInstanceOf(Date);
    expect(invoice.header.issueDate.getUTCFullYear()).toBe(2026);
    expect(invoice.header.issueDate.getUTCMonth()).toBe(0); // January (0-indexed)
    expect(invoice.header.issueDate.getUTCDate()).toBe(15);
    expect(invoice.header.currency).toBe('EUR');
    expect(invoice.header.buyerReference).toBe('991-12345-67');
  });

  it('parses seller party including vatId from PartyTaxScheme[VAT]', () => {
    const invoice = parseUblXml(sampleXml);
    const { seller } = invoice;
    expect(seller.name).toBe('Test Seller GmbH');
    expect(seller.vatId).toBe('DE123456789');
    // PartyLegalEntity/CompanyID → legalRegistrationId
    expect(seller.legalRegistrationId).toBe('HRB 123456');
    expect(seller.address.street).toBe('Musterstraße 1');
    expect(seller.address.city).toBe('Berlin');
    expect(seller.address.zip).toBe('10115');
    expect(seller.address.countryCode).toBe('DE');
  });

  it('parses buyer party', () => {
    const invoice = parseUblXml(sampleXml);
    const { buyer } = invoice;
    expect(buyer.name).toBe('Test Buyer AG');
    expect(buyer.address.street).toBe('Beispielweg 2');
    expect(buyer.address.city).toBe('München');
  });

  it('parses line items correctly', () => {
    const invoice = parseUblXml(sampleXml);
    const { lines } = invoice;
    expect(lines).toHaveLength(1);
    expect(lines[0].id).toBe('1');
    expect(lines[0].quantity.toString()).toBe('5');
    expect(lines[0].unitPrice.toNumber()).toBe(200);
    expect(lines[0].product.name).toBe('Test Product');
    expect(lines[0].product.description).toBe('A test product');
    expect(lines[0].product.unitCode).toBe('C62');
  });

  it('parses tax breakdowns from TaxTotal/TaxSubtotal', () => {
    const invoice = parseUblXml(sampleXml);
    const { taxBreakdowns } = invoice;
    expect(taxBreakdowns).toHaveLength(1);
    expect(taxBreakdowns[0].ratePercent.toNumber()).toBe(19);
    expect(taxBreakdowns[0].basisAmount.toNumber()).toBe(1000);
    expect(taxBreakdowns[0].calculatedAmount.toNumber()).toBe(190);
    expect(taxBreakdowns[0].categoryCode).toBe('S');
  });

  it('parses CreditNote root and sets typeCode to CREDIT_NOTE', () => {
    const creditNoteXml = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:CreditNote xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
               xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
               xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>CN-001</cbc:ID>
  <cbc:IssueDate>2026-02-01</cbc:IssueDate>
  <cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-00000-01</cbc:BuyerReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>Seller Corp</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>Test St 1</cbc:StreetName>
        <cbc:CityName>Hamburg</cbc:CityName>
        <cbc:PostalZone>20095</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>Buyer Inc</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>Sample Ave 5</cbc:StreetName>
        <cbc:CityName>Frankfurt</cbc:CityName>
        <cbc:PostalZone>60311</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:CreditNoteLine>
    <cbc:ID>1</cbc:ID>
    <cbc:CreditedQuantity unitCode="C62">1</cbc:CreditedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>Returned Item</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount>
    </cac:Price>
  </cac:CreditNoteLine>
</ubl:CreditNote>`;

    const invoice = parseUblXml(creditNoteXml);
    expect(invoice.header.typeCode).toBe(InvoiceType.CREDIT_NOTE);
    expect(invoice.header.id).toBe('CN-001');
    expect(invoice.lines).toHaveLength(1);
    expect(invoice.lines[0].product.name).toBe('Returned Item');
  });

  it('throws on XML with no Invoice or CreditNote root', () => {
    expect(() => parseUblXml('<foo/>')).toThrow(/missing Invoice or CreditNote/i);
  });

  it('throws on malformed XML (not XML at all)', () => {
    expect(() => parseUblXml('not xml at all')).toThrow(/malformed/i);
  });

  it('throws on empty input', () => {
    expect(() => parseUblXml('')).toThrow(/malformed/i);
  });
});
