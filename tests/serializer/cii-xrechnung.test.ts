/**
 * Unit tests for serializeCiiXrechnung — dedicated CII XRECHNUNG 3.0 serializer.
 *
 * Verifies:
 *   - GENXR-03: dedicated CII path exports serializeCiiXrechnung
 *   - GENXR-04: correct two-element ExchangedDocumentContext with exact URNs
 *     in KoSIT-specified order (BusinessProcess FIRST, Guideline SECOND)
 *   - BR-DE-15 fallback: BuyerReference emitted when absent from header
 *   - Pitfall 1 guard: GuidelineID contains no ':standard:' substring
 *   - Golden file regression: output is stable across refactors
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { serializeCiiXrechnung } from '../../src/serializer/cii-xrechnung.js';
import { InvoiceType } from '../../src/model/invoice.js';
import type { Invoice } from '../../src/model/invoice.js';
import { TaxCategoryCode } from '../../src/model/tax.js';
import { normalizeXml } from '../helpers/xml.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Seed invoice — includes buyerReference (explicit Leitweg-ID)
// ---------------------------------------------------------------------------
const seedInvoice: Invoice = {
  header: {
    id: 'RE-2026-000456',
    typeCode: InvoiceType.INVOICE,
    issueDate: new Date('2026-06-09'),
    currency: 'EUR',
    buyerReference: '991-98765-40',
  },
  seller: {
    name: 'Muster Software GmbH',
    address: {
      street: 'Musterstrasse 1',
      city: 'Berlin',
      zip: '10117',
      countryCode: 'DE',
    },
    vatId: 'DE111111125',
    contact: {
      name: 'Rechnungsstelle',
      phone: '+49 30 1234567',
      email: 'rechnung@example.com',
    },
    electronicAddress: { value: 'rechnung@example.com', scheme: 'EM' },
  },
  buyer: {
    name: 'Stadtverwaltung Musterstadt',
    address: {
      street: 'Rathausplatz 1',
      city: 'Musterstadt',
      zip: '12345',
      countryCode: 'DE',
    },
    electronicAddress: { value: 'rechnungseingang@musterstadt.de', scheme: 'EM' },
  },
  lines: [
    {
      id: '1',
      product: {
        name: 'Service Fees',
        unitCode: 'C62',
        vatCategoryCode: TaxCategoryCode.AE,
        vatRatePercent: new Decimal('0'),
      },
      quantity: new Decimal('1'),
      unitPrice: new Decimal('1100.00'),
    },
  ],
  taxBreakdowns: [
    {
      categoryCode: TaxCategoryCode.AE,
      ratePercent: new Decimal('0'),
      basisAmount: new Decimal('1100.00'),
      calculatedAmount: new Decimal('0.00'),
      exemptionReason: 'Reverse Charge',
    },
  ],
  paymentMeans: {
    typeCode: '30',
    payeeIban: 'DE02120300000000202051',
    payeeBic: 'BYLADEM1001',
  },
};

// Seed without buyerReference — exercises BR-DE-15 fallback
const seedInvoiceNoRef: Invoice = {
  ...seedInvoice,
  header: {
    id: seedInvoice.header.id,
    typeCode: seedInvoice.header.typeCode,
    issueDate: seedInvoice.header.issueDate,
    currency: seedInvoice.header.currency,
    // buyerReference intentionally absent
  },
};

describe('serializeCiiXrechnung — CII XRECHNUNG 3.0 dedicated path (GENXR-03, GENXR-04)', () => {
  const actual = serializeCiiXrechnung(seedInvoice);

  // ---- Both ExchangedDocumentContext children present (GENXR-04) -----------

  it('emits BusinessProcessSpecifiedDocumentContextParameter', () => {
    expect(actual).toContain('BusinessProcessSpecifiedDocumentContextParameter');
  });

  it('emits GuidelineSpecifiedDocumentContextParameter', () => {
    expect(actual).toContain('GuidelineSpecifiedDocumentContextParameter');
  });

  it('BusinessProcess element appears BEFORE Guideline element in output (KoSIT order)', () => {
    const bpIdx = actual.indexOf('BusinessProcessSpecifiedDocumentContextParameter');
    const glIdx = actual.indexOf('GuidelineSpecifiedDocumentContextParameter');
    expect(bpIdx).toBeGreaterThanOrEqual(0);
    expect(glIdx).toBeGreaterThanOrEqual(0);
    expect(bpIdx).toBeLessThan(glIdx);
  });

  // ---- Exact URN values (GENXR-04, Pitfall 1 guard) -----------------------

  it('GuidelineID is the exact XRechnung 3.0 CIUS URN', () => {
    expect(actual).toContain(
      'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
    );
  });

  it('GuidelineID does NOT contain the stale :standard: form (Pitfall 1)', () => {
    expect(actual).not.toContain('kosit:standard:');
    expect(actual).not.toContain(':xrechnung_2.');
  });

  it('BusinessProcessID is the exact Peppol billing URN', () => {
    expect(actual).toContain('urn:fdc:peppol.eu:2017:poacc:billing:01:1.0');
  });

  // ---- BuyerReference / BT-10 (BR-DE-15) ----------------------------------

  it('uses explicitly provided buyerReference', () => {
    expect(actual).toContain('<ram:BuyerReference>991-98765-40</ram:BuyerReference>');
  });

  it('emits fallback BuyerReference when header.buyerReference is absent (BR-DE-15)', () => {
    const out = serializeCiiXrechnung(seedInvoiceNoRef);
    expect(out).toContain('<ram:BuyerReference>Leitweg-Id nicht angegeben</ram:BuyerReference>');
  });

  // ---- Namespace declarations ----------------------------------------------

  it('has all four CII namespace declarations on root', () => {
    expect(actual).toContain('xmlns:rsm=');
    expect(actual).toContain('xmlns:ram=');
    expect(actual).toContain('xmlns:udt=');
    expect(actual).toContain('xmlns:qdt=');
  });

  // ---- Invoice content sanity checks --------------------------------------

  it('contains invoice ID', () => {
    expect(actual).toContain('<ram:ID>RE-2026-000456</ram:ID>');
  });

  it('contains seller VAT ID', () => {
    expect(actual).toContain('DE111111125');
  });

  it('contains reverse-charge line item with CategoryCode AE', () => {
    expect(actual).toContain('<ram:CategoryCode>AE</ram:CategoryCode>');
  });

  it('contains GrandTotalAmount 1100.00', () => {
    expect(actual).toContain('<ram:GrandTotalAmount>1100.00</ram:GrandTotalAmount>');
  });

  it('contains exemptionReason Reverse Charge', () => {
    expect(actual).toContain('Reverse Charge');
  });

  // ---- Golden file comparison (regression guard) --------------------------

  it('matches checked-in golden fixture', () => {
    const goldenPath = path.join(__dirname, '../../tests/golden/cii-xrechnung/invoice.xml');
    if (!fs.existsSync(goldenPath)) {
      // First run: generate the golden file so subsequent runs validate it.
      fs.mkdirSync(path.dirname(goldenPath), { recursive: true });
      fs.writeFileSync(goldenPath, actual, 'utf-8');
      console.warn('Golden file generated at', goldenPath, '— commit this file and re-run tests');
      return;
    }
    const expected = fs.readFileSync(goldenPath, 'utf-8');
    expect(normalizeXml(actual)).toBe(normalizeXml(expected));
  });
});
