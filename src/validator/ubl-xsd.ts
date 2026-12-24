/**
 * UBL 2.1 XSD structural validation (VALX-02).
 *
 * Validates a UBL XRechnung XML string against the vendored OASIS UBL 2.1
 * schema set (`schemas/ubl/`) using xmllint-wasm (pure WASM, no native dep).
 * Structural/XSD only — no KoSIT BR-DE Schematron.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { validateXML } from 'xmllint-wasm';
import { schemasDir } from './asset-root.js';

export interface UblValidationError {
  message: string;
  line?: number;
  file?: string;
}

export interface UblValidationResult {
  valid: boolean;
  errors: UblValidationError[];
}

const SCHEMA_DIR = join(schemasDir(), 'ubl');

const readCommon = (name: string) =>
  readFileSync(join(SCHEMA_DIR, 'common', name), 'utf-8');

/**
 * Preloaded common XSD modules. The `fileName` of each entry MUST equal the
 * exact `schemaLocation` string used by the importing schema — the maindoc
 * schemas reference `../common/<file>`, and the common schemas reference each
 * other relative to that same `../common/` virtual directory (Pitfall 4).
 */
const COMMON_PRELOADS = [
  'UBL-CommonAggregateComponents-2.1.xsd',
  'UBL-CommonBasicComponents-2.1.xsd',
  'UBL-CommonExtensionComponents-2.1.xsd',
  'UBL-QualifiedDataTypes-2.1.xsd',
  'UBL-UnqualifiedDataTypes-2.1.xsd',
  'CCTS_CCT_SchemaModule-2.1.xsd',
  'UBL-ExtensionContentDataType-2.1.xsd',
].map((name) => ({
  // xmllint-wasm writes preload entries to a FLAT emscripten in-memory FS:
  // a `fileName` containing `../` or a nested dir fails with ENOENT. So every
  // schema is registered under its bare filename at the FS root, and the
  // maindoc's `../common/<file>` schemaLocations are rewritten to bare names
  // below (the common schemas already reference each other by bare name).
  fileName: name,
  contents: readCommon(name).replace(/\.\.\/common\//g, ''),
}));

/** Detect the UBL document type from the root element. */
function detectDocType(xml: string): 'Invoice' | 'CreditNote' {
  // Find the first element after the XML declaration / whitespace.
  const m = xml.match(/<(?:[A-Za-z0-9_]+:)?(Invoice|CreditNote)[\s>]/);
  return m && m[1] === 'CreditNote' ? 'CreditNote' : 'Invoice';
}

/**
 * Validate a UBL XML string against the UBL 2.1 XSD (Invoice or CreditNote,
 * auto-detected from the root element). Resolves to `{ valid, errors }`.
 */
export async function validateUblXml(xml: string): Promise<UblValidationResult> {
  const docType = detectDocType(xml);
  const maindocFile = `UBL-${docType}-2.1.xsd`;
  const maindocContents = readFileSync(
    join(SCHEMA_DIR, 'maindoc', maindocFile),
    'utf-8',
  ).replace(/\.\.\/common\//g, '');

  const result = await validateXML({
    xml: [{ fileName: 'document.xml', contents: xml }],
    schema: [{ fileName: maindocFile, contents: maindocContents }],
    preload: COMMON_PRELOADS,
  });

  return {
    valid: result.valid,
    errors: (result.errors ?? []).map((e) => {
      if (typeof e === 'string') return { message: e };
      const err: UblValidationError = { message: e.message };
      if (e.loc?.lineNumber !== undefined) err.line = e.loc.lineNumber;
      if (e.loc?.fileName !== undefined) err.file = e.loc.fileName;
      return err;
    }),
  };
}
