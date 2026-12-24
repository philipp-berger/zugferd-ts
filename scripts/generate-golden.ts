/**
 * One-off script to generate golden XML fixtures for all profiles.
 * Run with: npx tsx scripts/generate-golden.ts
 *
 * Generates:
 *   tests/golden/en16931/invoice.xml
 *   tests/golden/minimum/invoice.xml
 *   tests/golden/basicwl/invoice.xml
 *   tests/golden/basic/invoice.xml
 *   tests/golden/extended/invoice.xml
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { Decimal } from 'decimal.js';
import { serializeToXml } from '../src/serializer/cii.js';
import { ZugferdProfile, InvoiceType } from '../src/model/invoice.js';
import type { Invoice } from '../src/model/invoice.js';
import { TaxCategoryCode } from '../src/model/tax.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN_DIR = path.join(__dirname, '..', 'tests', 'golden');

// ---------------------------------------------------------------------------
// Base seed invoice (used for all profiles)
// ---------------------------------------------------------------------------
const baseSeedInvoice: Invoice = {
  header: {
    id: 'RE-2026-000123',
    typeCode: InvoiceType.INVOICE,
    issueDate: new Date('2026-06-08'),
    currency: 'EUR',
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
    bankDetails: {
      iban: 'DE02120300000000202051',
      bic: 'BYLADEM1001',
    },
  },
  buyer: {
    name: 'Hotel Beispiel GmbH',
    address: {
      street: 'Hotelstrasse 15',
      city: 'Muenchen',
      zip: '80333',
      countryCode: 'DE',
    },
    vatId: 'DE123456789',
    electronicAddress: { value: 'rechnung@hotel-beispiel.de', scheme: 'EM' },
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

// ---------------------------------------------------------------------------
// EXTENDED seed invoice (adds sub-line + document charge)
// ---------------------------------------------------------------------------
const extendedSeedInvoice: Invoice = {
  ...baseSeedInvoice,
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
      // Sub-line items (EXTENDED only — typed extension)
      ...({
        subItems: [
          {
            id: '1.1',
            product: {
              name: 'Setup Fee',
              unitCode: 'C62',
              vatCategoryCode: TaxCategoryCode.AE,
              vatRatePercent: new Decimal('0'),
            },
            quantity: new Decimal('1'),
            unitPrice: new Decimal('200.00'),
          },
        ],
      } as object),
    },
  ],
  charges: [
    {
      amount: new Decimal('50.00'),
      reason: 'Processing Fee',
      taxCategoryCode: TaxCategoryCode.AE,
      taxRatePercent: new Decimal('0'),
    },
  ],
};

// ---------------------------------------------------------------------------
// Generate each profile
// ---------------------------------------------------------------------------
function writeGolden(profile: ZugferdProfile, invoice: Invoice, dir: string): void {
  const xml = serializeToXml(invoice, profile);
  const outDir = path.join(GOLDEN_DIR, dir);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'invoice.xml');
  fs.writeFileSync(outPath, xml, 'utf-8');
  console.log(`Written: ${outPath}`);
}

writeGolden(ZugferdProfile.EN16931, baseSeedInvoice, 'en16931');
writeGolden(ZugferdProfile.MINIMUM, baseSeedInvoice, 'minimum');
writeGolden(ZugferdProfile.BASICWL, baseSeedInvoice, 'basicwl');
writeGolden(ZugferdProfile.BASIC, baseSeedInvoice, 'basic');
writeGolden(ZugferdProfile.EXTENDED, extendedSeedInvoice, 'extended');

console.log('\nAll golden fixtures generated. Verify manually before committing.');
