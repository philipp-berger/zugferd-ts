/**
 * EN16931 Schematron validation via node-schematron (VALX-03).
 *
 * Runs the preprocessed EN16931 CII business-rule Schematron (pure-JS,
 * fontoxpath — no native dep, no XSLT engine). The schema is parsed once at
 * module load.
 *
 * NOTE: the KoSIT XRechnung BR-DE Schematron (VALX-04) is intentionally NOT
 * handled here — it is an XSLT2 stylesheet disguised as Schematron and cannot
 * be consumed by node-schematron. BR-DE validation is
 * available only via the dev/CI Saxon-JS script (proprietary, not bundled).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { Schema } from 'node-schematron';
import { schemasDir } from './asset-root.js';
import type { ValidationIssue, ValidationResult } from './types.js';

const SCH_PATH = join(schemasDir(), 'schematron', 'en16931-cii.sch');

// Parse the Schematron once — it is static and parsing is the expensive step.
let cachedSchema: Schema | null = null;
function getSchema(): Schema {
  if (cachedSchema === null) {
    cachedSchema = Schema.fromString(readFileSync(SCH_PATH, 'utf-8')) as Schema;
  }
  return cachedSchema;
}

/**
 * Validate a CII XML string against the EN16931 business rules.
 * Failed asserts (`isReport: false`) map to `error`; reports map to `warning`.
 */
export function validateEn16931Schematron(xml: string): ValidationResult {
  const results = getSchema().validateString(xml);

  const issues: ValidationIssue[] = results.map((r) => {
    const issue: ValidationIssue = {
      severity: r.isReport ? 'warning' : 'error',
      message: (r.message ?? '').trim() || (r.assertId ?? 'assertion failed'),
      source: 'schematron',
    };
    if (r.assertId) issue.ruleId = r.assertId;
    return issue;
  });

  return { valid: issues.every((i) => i.severity !== 'error'), issues };
}
