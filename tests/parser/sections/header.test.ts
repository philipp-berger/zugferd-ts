/**
 * Unit tests for src/parser/sections/header.ts
 *
 * Uses the golden XML fixtures from tests/golden/ to verify field extraction.
 * Each golden file is parsed via CII_PARSER, then parseHeader() is called on
 * the CrossIndustryInvoice root node.
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { CII_PARSER } from '../../../src/parser/shared.js';
import { parseHeader } from '../../../src/parser/sections/header.js';
import { InvoiceType } from '../../../src/model/invoice.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden');

function parseCii(profile: string) {
  const xml = fs.readFileSync(path.join(GOLDEN_DIR, profile, 'invoice.xml'), 'utf-8');
  return CII_PARSER.parse(xml).CrossIndustryInvoice;
}

// ---------------------------------------------------------------------------
// MINIMUM profile — bare minimum fields
// ---------------------------------------------------------------------------

describe('parseHeader — MINIMUM golden', () => {
  const cii = parseCii('minimum');
  const header = parseHeader(cii);

  it('extracts invoice id', () => {
    expect(header.id).toBe('RE-2026-000123');
  });

  it('extracts typeCode as InvoiceType', () => {
    expect(header.typeCode).toBe(InvoiceType.INVOICE);
    expect(header.typeCode).toBe('380');
  });

  it('parses issueDate as UTC Date', () => {
    expect(header.issueDate).toBeInstanceOf(Date);
    expect(header.issueDate.toISOString().slice(0, 10)).toBe('2026-06-08');
  });

  it('extracts currency', () => {
    expect(header.currency).toBe('EUR');
  });

  it('has no note (absent in MINIMUM)', () => {
    expect(header.note).toBeUndefined();
  });

  it('has no deliveryDate (empty element)', () => {
    // <ApplicableHeaderTradeDelivery/> must not be treated as an object
    expect(header.deliveryDate).toBeUndefined();
  });

  it('has no taxCurrency', () => {
    expect(header.taxCurrency).toBeUndefined();
  });

  it('has no buyerReference', () => {
    expect(header.buyerReference).toBeUndefined();
  });

  it('has no purchaseOrderRef', () => {
    expect(header.purchaseOrderRef).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// EN16931 profile — same seed but uses en16931 golden
// ---------------------------------------------------------------------------

describe('parseHeader — EN16931 golden', () => {
  const cii = parseCii('en16931');
  const header = parseHeader(cii);

  it('extracts invoice id', () => {
    expect(header.id).toBe('RE-2026-000123');
  });

  it('parses issueDate correctly', () => {
    expect(header.issueDate.toISOString().slice(0, 10)).toBe('2026-06-08');
  });

  it('extracts currency', () => {
    expect(header.currency).toBe('EUR');
  });

  it('has no deliveryDate (empty delivery element)', () => {
    expect(header.deliveryDate).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Date UTC safety — YYYYMMDD must not drift by timezone offset
// ---------------------------------------------------------------------------

describe('parseHeader — date UTC construction', () => {
  it('does not shift date by local timezone offset', () => {
    // Inject a synthetic XML with a known date to verify Date.UTC usage
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:factur-x.eu:1p0:minimum</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>TEST-001</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20260101</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement/>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
    const cii = CII_PARSER.parse(xml).CrossIndustryInvoice;
    const header = parseHeader(cii);
    // toISOString() is UTC — must be 2026-01-01, not 2025-12-31
    expect(header.issueDate.toISOString().slice(0, 10)).toBe('2026-01-01');
  });
});

// ---------------------------------------------------------------------------
// Optional fields present — synthetic XML with note, buyerReference, purchaseOrderRef
// ---------------------------------------------------------------------------

describe('parseHeader — optional fields', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>INV-999</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20260315</udt:DateTimeString>
    </ram:IssueDateTime>
    <ram:IncludedNote>
      <ram:Content>Payment within 30 days</ram:Content>
    </ram:IncludedNote>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>LEITWEG-12345</ram:BuyerReference>
      <ram:BuyerOrderReferencedDocument>
        <ram:IssuerAssignedID>PO-2026-001</ram:IssuerAssignedID>
      </ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent>
        <ram:OccurrenceDateTime>
          <udt:DateTimeString format="102">20260310</udt:DateTimeString>
        </ram:OccurrenceDateTime>
      </ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:TaxCurrencyCode>USD</ram:TaxCurrencyCode>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const cii = CII_PARSER.parse(xml).CrossIndustryInvoice;
  const header = parseHeader(cii);

  it('extracts note', () => {
    expect(header.note).toBe('Payment within 30 days');
  });

  it('extracts buyerReference', () => {
    expect(header.buyerReference).toBe('LEITWEG-12345');
  });

  it('extracts purchaseOrderRef', () => {
    expect(header.purchaseOrderRef).toBe('PO-2026-001');
  });

  it('parses deliveryDate from nested OccurrenceDateTime', () => {
    expect(header.deliveryDate).toBeInstanceOf(Date);
    expect(header.deliveryDate?.toISOString().slice(0, 10)).toBe('2026-03-10');
  });

  it('extracts taxCurrency', () => {
    expect(header.taxCurrency).toBe('USD');
  });
});

// ---------------------------------------------------------------------------
// Error cases
// ---------------------------------------------------------------------------

describe('parseHeader — error cases', () => {
  it('throws when ExchangedDocument is missing', () => {
    const cii = { SupplyChainTradeTransaction: {} };
    expect(() => parseHeader(cii)).toThrow('missing ExchangedDocument');
  });

  it('throws when ID is missing', () => {
    const cii = {
      ExchangedDocument: { TypeCode: '380', IssueDateTime: { DateTimeString: { '#text': '20260101' } } },
      SupplyChainTradeTransaction: {
        ApplicableHeaderTradeSettlement: { InvoiceCurrencyCode: 'EUR' },
      },
    };
    expect(() => parseHeader(cii)).toThrow('missing ExchangedDocument.ID');
  });

  it('throws when InvoiceCurrencyCode is missing', () => {
    const cii = {
      ExchangedDocument: {
        ID: 'X',
        TypeCode: '380',
        IssueDateTime: { DateTimeString: { '#text': '20260101' } },
      },
      SupplyChainTradeTransaction: {
        ApplicableHeaderTradeSettlement: {},
      },
    };
    expect(() => parseHeader(cii)).toThrow('missing InvoiceCurrencyCode');
  });
});
