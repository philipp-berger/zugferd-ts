/**
 * Build-time veraPDF rule compiler (VALPDF-01).
 *
 * Reads the vendored veraPDF CC-BY-4.0 validation-profile XML files under
 * scripts/verapdf-profiles/ and emits src/pdfa/rules.generated.ts — one typed
 * RuleDescriptor per rule, with the verbatim `<test>` expression preserved so it
 * genuinely drives runtime evaluation (see src/pdfa/evaluator.ts).
 *
 * The generated file carries the required veraPDF CC-BY-4.0 attribution header
 * (VALPDF-05).
 *
 * Run with: npm run build:rules   (i.e. npx tsx scripts/compile-verapdf-rules.ts)
 *
 * The rule data is vendored (not fetched at build time) to keep builds
 * reproducible and free of any network dependency; the XML files reproduce the
 * verbatim veraPDF test expressions for the ZUGFeRD-relevant subset.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';
import { canParseExpr } from '../src/pdfa/evaluator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILES_DIR = path.join(__dirname, 'verapdf-profiles');
const OUT_FILE = path.join(__dirname, '..', 'src', 'pdfa', 'rules.generated.ts');

// Profile files in selection order (1b container rules, then 3b-specific rules).
const PROFILE_FILES = ['PDFA-1b-subset.xml', 'PDFA-3b-subset.xml'];

interface CompiledRule {
  id: string;
  specification: string;
  clause: string;
  testNumber: number;
  objectType: string;
  description: string;
  test: string;
  errorMessage: string;
  errorArguments: string[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  // keep <test> text verbatim; do not trim/transform
  trimValues: true,
  processEntities: true,
});

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

function compileProfile(file: string): CompiledRule[] {
  const xml = fs.readFileSync(path.join(PROFILES_DIR, file), 'utf-8');
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const profile = parsed.profile as Record<string, unknown> | undefined;
  if (!profile) throw new Error(`${file}: missing <profile> root`);
  const rulesContainer = profile.rules as Record<string, unknown> | undefined;
  const rules = asArray(rulesContainer?.rule as unknown);

  const out: CompiledRule[] = [];
  for (const r of rules as Array<Record<string, unknown>>) {
    const objectType = String(r['@_object']);
    const idNode = r.id as Record<string, unknown>;
    const specification = String(idNode['@_specification']);
    const clause = String(idNode['@_clause']);
    const testNumber = Number(idNode['@_testNumber']);
    const description = String(r.description ?? '').trim();
    const test = String(r.test).trim();

    const errorNode = r.error as Record<string, unknown> | undefined;
    const errorMessage = String(errorNode?.message ?? '').trim();
    const argsNode = errorNode?.arguments as Record<string, unknown> | undefined;
    const errorArguments = asArray(argsNode?.argument as unknown).map((a) => String(a));

    // Fail the build if a test uses a grammar form the evaluator cannot parse.
    if (!canParseExpr(test)) {
      throw new Error(
        `${file}: rule ${specification}:${clause}:${testNumber} has a test expression ` +
          `the mini-evaluator cannot parse: "${test}"`,
      );
    }

    out.push({
      id: `${specification}:${clause}:${testNumber}`,
      specification,
      clause,
      testNumber,
      objectType,
      description,
      test,
      errorMessage,
      errorArguments,
    });
  }
  return out;
}

function emit(rules: CompiledRule[]): string {
  const header = `/**
 * AUTO-GENERATED — do not edit manually.
 * Regenerate: npm run build:rules
 *
 * Rule data compiled from veraPDF validation profiles
 * (https://github.com/veraPDF/veraPDF-validation-profiles).
 * Copyright the veraPDF Consortium, licensed under CC-BY-4.0
 * (https://creativecommons.org/licenses/by/4.0/).
 *
 * Transformation applied: veraPDF XML profile format -> TypeScript rule descriptors.
 * Subset selected: ZUGFeRD PDF/A-3b relevant rules (~22 rules of 146 total).
 * Selection criteria: rules checkable via the pdf-lib object model without
 *   font-program / colour-space / content-stream parsing; container +
 *   embedded-file focused.
 */
`;

  const body = rules
    .map((r) => {
      const args =
        r.errorArguments.length === 0
          ? '[]'
          : `[${r.errorArguments.map((a) => JSON.stringify(a)).join(', ')}]`;
      return `  {
    id: ${JSON.stringify(r.id)},
    specification: ${JSON.stringify(r.specification)},
    clause: ${JSON.stringify(r.clause)},
    testNumber: ${r.testNumber},
    objectType: ${JSON.stringify(r.objectType)},
    description: ${JSON.stringify(r.description)},
    test: ${JSON.stringify(r.test)},
    errorMessage: ${JSON.stringify(r.errorMessage)},
    errorArguments: ${args},
  },`;
    })
    .join('\n');

  return `${header}
export interface RuleDescriptor {
  /** Rule id, e.g. "ISO_19005_3:6.8:3". */
  id: string;
  /** "ISO_19005_1" | "ISO_19005_3". */
  specification: string;
  /** ISO 19005 clause, e.g. "6.8". */
  clause: string;
  /** Rule ordinal within the clause. */
  testNumber: number;
  /** veraPDF feature-model object type the rule applies to. */
  objectType: string;
  description: string;
  /** Verbatim veraPDF test expression — evaluated at runtime by the mini-evaluator. */
  test: string;
  /** Error message template (%1, %2 argument slots). */
  errorMessage: string;
  /** Property names whose values fill the message slots. */
  errorArguments: string[];
}

export const RULES: RuleDescriptor[] = [
${body}
];
`;
}

function main(): void {
  const all: CompiledRule[] = [];
  for (const file of PROFILE_FILES) {
    all.push(...compileProfile(file));
  }
  const ts = emit(all);
  fs.writeFileSync(OUT_FILE, ts, 'utf-8');
  // eslint-disable-next-line no-console
  console.log(`Compiled ${all.length} veraPDF rules → ${path.relative(process.cwd(), OUT_FILE)}`);
}

main();
