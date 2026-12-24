// Build a COMPLETE EN16931 invoice via the library, serialize CII, embed into a
// self-generated blank PDF/A-3b, write it out, and validate with Mustang.
// Goal: 0 failed EN16931 rules → green in portinvoice.
import { writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PDFDocument, rgb } from 'pdf-lib';
import { Decimal } from 'decimal.js';
import {
  serializeToXml,
  embedXml,
  validateXml,
  summarize,
  ZugferdProfile,
  InvoiceType,
  TaxCategoryCode,
} from '../dist/index.js';

const pexec = promisify(execFile);
// Optional Mustangproject CLI jar for cross-validation. Set MUSTANG_JAR to enable;
// when unset the script still serializes/embeds/validates with the bundled pure-JS
// tooling and just skips the Java cross-check.
const JAR = process.env.MUSTANG_JAR;
const OUT = process.argv[2] || process.env.SAMPLE_OUT || 'zugferd-ts-valid-sample.pdf';

// Standard-rated (S, 19%) invoice — simplest path to a fully valid EN16931 doc.
const invoice = {
  header: {
    id: 'RE-2026-000777',
    typeCode: InvoiceType.INVOICE,
    issueDate: new Date('2026-06-09'),
    deliveryDate: new Date('2026-06-09'), // BT-72 → BR-FX-EN-04
    currency: 'EUR',
    buyerReference: 'DEMO-001', // BT-10 (BR-DE-15, harmless for EN16931)
  },
  seller: {
    name: 'Muster Software GmbH',
    address: { street: 'Musterstrasse 1', city: 'Berlin', zip: '10117', countryCode: 'DE' },
    vatId: 'DE111111125',
    contact: { name: 'Rechnungsstelle', phone: '+49 30 1234567', email: 'rechnung@example.com' },
    electronicAddress: { value: 'rechnung@example.com', scheme: 'EM' },
    bankDetails: { iban: 'DE02120300000000202051', bic: 'BYLADEM1001' },
  },
  buyer: {
    name: 'Hotel Beispiel GmbH',
    address: { street: 'Hotelstrasse 15', city: 'Muenchen', zip: '80333', countryCode: 'DE' },
    vatId: 'DE123456789',
    electronicAddress: { value: 'rechnung@hotel-beispiel.de', scheme: 'EM' },
  },
  lines: [
    {
      id: '1',
      product: {
        name: 'Service Fees',
        unitCode: 'C62',
        vatCategoryCode: TaxCategoryCode.S,
        vatRatePercent: new Decimal('19'),
      },
      quantity: new Decimal('1'),
      unitPrice: new Decimal('1000.00'),
    },
  ],
  taxBreakdowns: [
    {
      categoryCode: TaxCategoryCode.S,
      ratePercent: new Decimal('19'),
      basisAmount: new Decimal('1000.00'),
      calculatedAmount: new Decimal('190.00'),
    },
  ],
  paymentMeans: { typeCode: '30', payeeIban: 'DE02120300000000202051', payeeBic: 'BYLADEM1001' },
  paymentTerms: {
    description: 'Zahlbar innerhalb 14 Tagen netto',
    dueDate: new Date('2026-06-23'), // BT-9 → BR-CO-25
  },
};

const xml = serializeToXml(invoice, ZugferdProfile.EN16931);

// Library's OWN pure-JS validator (XSD + EN16931 Schematron) — no Java.
const selfRes = await validateXml(xml, { profile: ZugferdProfile.EN16931 });
console.log('lib validateXml:', JSON.stringify(summarize(selfRes.issues)));
const selfFatal = selfRes.issues.filter((i) => i.severity === 'fatal' || i.severity === 'error');
if (selfFatal.length) console.log('lib fatal/error:', JSON.stringify(selfFatal, null, 0));

// blank vector-only PDF (no font → PDF/A-3b clean)
const doc = await PDFDocument.create();
const page = doc.addPage([595, 842]);
page.drawRectangle({ x: 50, y: 740, width: 495, height: 60, color: rgb(0.2, 0.4, 0.8) });
const blank = await doc.save();

const out = await embedXml(blank, xml, { profile: ZugferdProfile.EN16931 });
await writeFile(OUT, out);
console.log(JSON.stringify({ out: OUT, bytes: out.length }));

// Optional Java cross-check (Mustangproject). Skipped unless MUSTANG_JAR is set.
if (!JAR) {
  console.log('MUSTANG_JAR unset — skipping Java cross-check (pure-JS validation above stands).');
  process.exit(selfFatal.length ? 1 : 0);
}

// Mustang validate
let mout = '';
try {
  const r = await pexec('java', ['-jar', JAR, '--action', 'validate', '--source', OUT], { maxBuffer: 64 * 1024 * 1024 });
  mout = r.stdout + r.stderr;
} catch (e) {
  mout = (e.stdout || '') + (e.stderr || '');
}
const infoLine = (mout.match(/Parsed PDF:.*/) || [''])[0];
const errIds = (mout.match(/ErrorIDs: \[(.*?)\]/) || [, ''])[1];
const xmlSummary = (mout.match(/<summary status="(\w+)"\/>\s*<\/xml>/) || [])[1] || (mout.match(/<rules>[\s\S]*?<failed>(\d+)<\/failed>/) || [])[1];
console.log(infoLine);
console.log('failed ErrorIDs:', errIds || '(none)');
// dump full <messages> for any remaining failures
const msgs = (mout.match(/<messages>[\s\S]*?<\/messages>/) || [''])[0];
if (/type="[0-9]"/.test(msgs)) console.log(msgs.replace(/\n\s*\n/g, '\n'));
