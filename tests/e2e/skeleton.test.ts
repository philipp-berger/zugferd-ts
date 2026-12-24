import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { serializeToXml, PROFILE_URNS } from '../../src/serializer/cii.js';
import { ZugferdProfile } from '../../src/model/invoice.js';
import type { Invoice } from '../../src/model/invoice.js';
import { toDecimalString } from '../../src/utils/money.js';

// ---------------------------------------------------------------------------
// Minimal invoice fixture for skeleton tests
// ---------------------------------------------------------------------------
const minimalInvoice: Invoice = {
  header: {
    id: 'RE-2024-001',
    typeCode: '380',
    issueDate: new Date('2024-01-15'),
  },
};

// ---------------------------------------------------------------------------
// CII XML skeleton tests
// ---------------------------------------------------------------------------
describe('serializeToXml — EN16931 skeleton', () => {
  let xml: string;

  // Run serialization once and reuse
  it('returns a non-empty string', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(typeof xml).toBe('string');
    expect(xml.length).toBeGreaterThan(0);
  });

  it('contains the CII root element rsm:CrossIndustryInvoice', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain('rsm:CrossIndustryInvoice');
  });

  it('contains rsm namespace declaration', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain(
      'xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"',
    );
  });

  it('contains ram namespace declaration', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain(
      'xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"',
    );
  });

  it('contains udt namespace declaration', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain(
      'xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"',
    );
  });

  it('contains qdt namespace declaration', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain(
      'xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"',
    );
  });

  it('contains the EN16931 GuidelineID URN', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain('urn:cen.eu:en16931:2017');
  });

  it('contains the invoice number from the input object', () => {
    xml = serializeToXml(minimalInvoice, ZugferdProfile.EN16931);
    expect(xml).toContain('RE-2024-001');
  });

  it('auto-escapes XML special characters in invoice ID (T-01-01)', () => {
    const maliciousInvoice: Invoice = {
      header: {
        id: 'RE-<script>alert("xss")</script>-001',
        typeCode: '380',
        issueDate: new Date('2024-01-15'),
      },
    };
    const escaped = serializeToXml(maliciousInvoice, ZugferdProfile.EN16931);
    // xmlbuilder2 must escape < and > — raw script tag must not appear
    expect(escaped).not.toContain('<script>');
    expect(escaped).toContain('&lt;script&gt;');
  });
});

// ---------------------------------------------------------------------------
// PROFILE_URNS map
// ---------------------------------------------------------------------------
describe('PROFILE_URNS', () => {
  it('has the correct EN16931 URN', () => {
    expect(PROFILE_URNS[ZugferdProfile.EN16931]).toBe('urn:cen.eu:en16931:2017');
  });

  it('has the correct MINIMUM URN', () => {
    expect(PROFILE_URNS[ZugferdProfile.MINIMUM]).toBe('urn:factur-x.eu:1p0:minimum');
  });

  it('has the correct BASICWL URN', () => {
    expect(PROFILE_URNS[ZugferdProfile.BASICWL]).toBe('urn:factur-x.eu:1p0:basicwl');
  });

  it('has the correct BASIC URN', () => {
    expect(PROFILE_URNS[ZugferdProfile.BASIC]).toBe(
      'urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic',
    );
  });

  it('has the correct EXTENDED URN', () => {
    expect(PROFILE_URNS[ZugferdProfile.EXTENDED]).toBe(
      'urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended',
    );
  });
});

// ---------------------------------------------------------------------------
// toDecimalString — money helper
// ---------------------------------------------------------------------------
describe('toDecimalString', () => {
  it('rounds 119.005 to 119.01 (HALF_UP)', () => {
    expect(toDecimalString(new Decimal('119.005'), 2)).toBe('119.01');
  });

  it('rounds 119.004 to 119.00 (HALF_UP, truncate)', () => {
    expect(toDecimalString(new Decimal('119.004'), 2)).toBe('119.00');
  });

  it('zero-pads to the specified decimal places', () => {
    expect(toDecimalString(new Decimal('5'), 2)).toBe('5.00');
  });

  it('uses dot separator, never comma', () => {
    expect(toDecimalString(new Decimal('1234.56'), 2)).not.toContain(',');
    expect(toDecimalString(new Decimal('1234.56'), 2)).toBe('1234.56');
  });

  it('handles 4 decimal places', () => {
    expect(toDecimalString(new Decimal('1.23456'), 4)).toBe('1.2346');
  });
});
