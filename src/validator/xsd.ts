/**
 * CII XSD validation via xmllint-wasm (VALX-01).
 *
 * Validates a CII XML string against the vendored Factur-X 1.08 XSD set for
 * its profile (auto-detected from the GuidelineID URN unless supplied).
 * Pure WASM — no native dependency.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { validateXML } from 'xmllint-wasm';
import { ZugferdProfile } from '../model/invoice.js';
import { detectProfile } from '../parser/cii.js';
import { schemasDir } from './asset-root.js';
import type { ValidationIssue, ValidationResult } from './types.js';

const SCHEMA_DIR = join(schemasDir(), 'cii');

/** Profile → Factur-X 1.08 main XSD filename. XRECHNUNG validates against the EN16931 XSD. */
const PROFILE_XSD: Record<ZugferdProfile, string> = {
  [ZugferdProfile.MINIMUM]: 'Factur-X_1.08_MINIMUM',
  [ZugferdProfile.BASICWL]: 'Factur-X_1.08_BASICWL',
  [ZugferdProfile.BASIC]: 'Factur-X_1.08_BASIC',
  [ZugferdProfile.EN16931]: 'Factur-X_1.08_EN16931',
  [ZugferdProfile.EXTENDED]: 'Factur-X_1.08_EXTENDED',
  [ZugferdProfile.XRECHNUNG]: 'Factur-X_1.08_EN16931',
};

/** The three datatype XSDs each main schema imports (same-dir bare names). */
const DATATYPE_SUFFIXES = [
  '_urn_un_unece_uncefact_data_standard_QualifiedDataType_100.xsd',
  '_urn_un_unece_uncefact_data_standard_ReusableAggregateBusinessInformationEntity_100.xsd',
  '_urn_un_unece_uncefact_data_standard_UnqualifiedDataType_100.xsd',
];

/**
 * Validate a CII XML string against its profile's XSD. The profile is
 * auto-detected from the document unless `profile` is supplied.
 */
export async function validateCiiXsd(
  xml: string,
  profile?: ZugferdProfile,
): Promise<ValidationResult> {
  const resolved = profile ?? detectProfile(xml);
  const base = PROFILE_XSD[resolved];
  const mainFile = `${base}.xsd`;

  const mainContents = readFileSync(join(SCHEMA_DIR, mainFile), 'utf-8');
  // The datatype schemas are imported by bare same-dir name — register each at
  // that flat filename in the WASM FS (flat FS, no nested dirs).
  const preload = DATATYPE_SUFFIXES.map((suffix) => {
    const fileName = `${base}${suffix}`;
    return { fileName, contents: readFileSync(join(SCHEMA_DIR, fileName), 'utf-8') };
  });

  const result = await validateXML({
    xml: [{ fileName: 'document.xml', contents: xml }],
    schema: [{ fileName: mainFile, contents: mainContents }],
    preload,
  });

  const issues: ValidationIssue[] = (result.errors ?? []).map((e) => {
    const issue: ValidationIssue = {
      ruleId: 'XSD',
      severity: 'error',
      message: typeof e === 'string' ? e : e.message,
      source: 'xsd',
    };
    if (typeof e !== 'string' && e.loc?.lineNumber !== undefined) {
      issue.line = e.loc.lineNumber;
    }
    return issue;
  });

  return { valid: result.valid, issues };
}
