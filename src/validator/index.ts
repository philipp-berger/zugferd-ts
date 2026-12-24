/**
 * Public XML validation API (VALX-01, VALX-03, VALX-05).
 *
 * `validateXml()` runs XSD (xmllint-wasm) and EN16931 Schematron
 * (node-schematron) over a CII XML string and returns one merged structured
 * {@link ValidationResult}. Both pure-JS / WASM — zero native dependency.
 *
 * The KoSIT XRechnung BR-DE Schematron (VALX-04) is NOT part of this public
 * API: it requires Saxon-JS (proprietary, Apache-2.0-incompatible) and is
 * available only via the dev/CI script `scripts/validate-xrechnung-ci.mjs`.
 */
import type { ZugferdProfile } from '../model/invoice.js';
import { validateCiiXsd } from './xsd.js';
import { validateEn16931Schematron } from './schematron.js';
import type { ValidationIssue, ValidationResult } from './types.js';

export type {
  ValidationResult,
  ValidationIssue,
  ValidationSeverity,
  ValidationSource,
} from './types.js';
export { summarize } from './types.js';
export { validateCiiXsd } from './xsd.js';
export { validateEn16931Schematron } from './schematron.js';

export interface ValidateXmlOptions {
  /** Run XSD schema validation (default true). */
  xsd?: boolean;
  /** Run EN16931 Schematron business-rule validation (default true). */
  schematron?: boolean;
  /** Override profile auto-detection for XSD selection. */
  profile?: ZugferdProfile;
}

/**
 * Validate a CII invoice XML against XSD + EN16931 Schematron, returning a
 * merged structured report. `valid` is true only when there are zero
 * `error`-severity issues from any engine.
 */
export async function validateXml(
  xml: string,
  options: ValidateXmlOptions = {},
): Promise<ValidationResult> {
  const { xsd = true, schematron = true, profile } = options;
  const issues: ValidationIssue[] = [];

  if (xsd) {
    const r = await validateCiiXsd(xml, profile);
    issues.push(...r.issues);
  }
  if (schematron) {
    const r = validateEn16931Schematron(xml);
    issues.push(...r.issues);
  }

  return { valid: issues.every((i) => i.severity !== 'error'), issues };
}
