/**
 * VALX-04 — KoSIT XRechnung BR-DE Schematron validation (dev/CI only).
 *
 * Runs the official KoSIT XRechnung CII Schematron (compiled to a Saxon SEF)
 * against a CII XRechnung XML document and prints every failed assertion.
 *
 * IMPORTANT — NOT a runtime dependency. saxon-js is proprietary (Saxonica
 * commercial / evaluation licence) and CANNOT be bundled with this Apache-2.0
 * library. It is a devDependency used only here, in dev/CI. The shipped package
 * validates XSD (xmllint-wasm, pure WASM) and EN16931 Schematron (node-schematron,
 * pure JS). BR-DE conformance is an additional dev/CI gate.
 *
 * Usage:
 *   node scripts/validate-xrechnung-ci.mjs [path/to/cii-xrechnung.xml]
 *
 * Defaults to the checked-in dedicated CII XRechnung golden
 * (tests/golden/cii-xrechnung/invoice.xml), which is produced by
 * serializeCiiXrechnung() and carries both the BusinessProcess and Guideline
 * ExchangedDocumentContext parameters that BR-DE expects.
 *
 * Exit code: 0 when there are no failed asserts, 1 otherwise (CI-friendly).
 *
 * Schematron source + compiled SEF: KoSIT XRechnung 3.0.2 (CII), vendored under
 * scripts/ci-assets/. See NOTICE for source and licence.
 */
import SaxonJS from 'saxon-js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEF_PATH = join(__dirname, 'ci-assets', 'XRechnung-CII-validation.sef.json');
const DEFAULT_XML = join(
  __dirname,
  '..',
  'tests',
  'golden',
  'cii-xrechnung',
  'invoice.xml',
);

/** Extract failed-assert and successful-report entries from an SVRL string. */
function parseSvrl(svrl) {
  const entries = [];
  const re =
    /<svrl:(failed-assert|successful-report)\b([^>]*)>([\s\S]*?)<\/svrl:\1>/g;
  let m;
  while ((m = re.exec(svrl)) !== null) {
    const [, kind, attrs, body] = m;
    const idMatch = /\bid="([^"]*)"/.exec(attrs);
    const flagMatch = /\bflag="([^"]*)"/.exec(attrs);
    const roleMatch = /\brole="([^"]*)"/.exec(attrs);
    const locMatch = /\blocation="([^"]*)"/.exec(attrs);
    const textMatch = /<svrl:text[^>]*>([\s\S]*?)<\/svrl:text>/.exec(body);
    entries.push({
      kind,
      id: idMatch ? idMatch[1] : '',
      flag: flagMatch ? flagMatch[1] : roleMatch ? roleMatch[1] : '',
      location: locMatch ? locMatch[1] : '',
      text: textMatch ? textMatch[1].replace(/\s+/g, ' ').trim() : '',
    });
  }
  return entries;
}

function main() {
  const xmlArg = process.argv[2];
  const xmlPath = xmlArg ? resolve(xmlArg) : DEFAULT_XML;

  let svrl;
  try {
    const result = SaxonJS.transform({
      stylesheetFileName: SEF_PATH,
      sourceText: readFileSync(xmlPath, 'utf8'),
      destination: 'serialized',
    });
    svrl = result.principalResult;
  } catch (err) {
    console.error('ERROR running Schematron via saxon-js:', err.message);
    process.exit(2);
  }

  const entries = parseSvrl(svrl);
  const failures = entries.filter((e) => e.kind === 'failed-assert');
  const reports = entries.filter((e) => e.kind === 'successful-report');

  console.log(`KoSIT XRechnung BR-DE Schematron (CII) — ${xmlPath}`);
  console.log(
    `  ${failures.length} failed assert(s), ${reports.length} report(s)\n`,
  );

  for (const f of failures) {
    const id = f.id ? `[${f.id}]` : '[assert]';
    const flag = f.flag ? ` (${f.flag})` : '';
    console.log(`  FAIL ${id}${flag} ${f.text}`);
    if (f.location) console.log(`       @ ${f.location}`);
  }
  for (const r of reports) {
    const id = r.id ? `[${r.id}]` : '[report]';
    console.log(`  REPORT ${id} ${r.text}`);
  }

  process.exit(failures.length === 0 ? 0 : 1);
}

main();
