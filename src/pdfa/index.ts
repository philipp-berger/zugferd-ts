/**
 * Public API for the pure-JS PDF/A-3b structural validator (verapdf-lite).
 *
 * `validatePdfA(pdfBytes)` loads the PDF with pdf-lib, extracts the feature-model
 * facts, evaluates the compiled veraPDF ZUGFeRD subset (~22 rules) plus the
 * ZUGFeRD-specific embedded-file checks, and returns a structured result aligned
 * with the XML validator's `{ valid, issues }` shape.
 *
 * Rule data is compiled at build time from the veraPDF CC-BY-4.0 validation
 * profiles (VALPDF-01/05); see scripts/compile-verapdf-rules.ts and
 * src/pdfa/rules.generated.ts.
 */

import { PDFDocument } from 'pdf-lib';
import { evaluate, extractAllFacts } from './engine.js';
import type { PdfaValidationResult } from './result.js';

export type { PdfaIssue, PdfaValidationResult, PdfaSeverity } from './result.js';
export type { RuleDescriptor } from './rules.generated.js';
export { RULES } from './rules.generated.js';

/**
 * Validate a PDF's structural PDF/A-3b + ZUGFeRD conformance.
 *
 * @param pdfBytes the PDF document bytes (e.g. the output of embedXml()).
 * @returns `{ valid, issues }`; `valid` is true only when there are zero
 *   error-severity issues.
 */
export async function validatePdfA(pdfBytes: Uint8Array): Promise<PdfaValidationResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  } catch (err) {
    // pdf-lib refuses to load encrypted PDFs by default (Pitfall 4). Encrypted
    // PDFs violate ISO_19005_1:6.1.3:2 (no Encrypt key); report that and stop.
    const message = (err as Error)?.message ?? String(err);
    if (/encrypt/i.test(message)) {
      return {
        valid: false,
        issues: [
          {
            ruleId: 'ISO_19005_1:6.1.3:2',
            clause: '6.1.3',
            severity: 'error',
            message:
              'The file trailer dictionary contains the Encrypt keyword; encrypted PDFs are not valid PDF/A-3b. Further structural checks were not performed.',
          },
        ],
      };
    }
    return {
      valid: false,
      issues: [
        {
          ruleId: 'PDFA:load-error',
          severity: 'error',
          message: `The PDF could not be parsed: ${message}`,
        },
      ],
    };
  }

  let result: PdfaValidationResult;
  try {
    const facts = extractAllFacts(doc);
    result = evaluate(facts);
  } catch (err) {
    // Fact extraction / rule evaluation run over UNTRUSTED bytes: a corrupt
    // FlateDecode /Metadata or /DestOutputProfile stream throws Z_DATA_ERROR
    // (decodePDFRawStream(...).decode()), a malformed /Pages tree throws, etc.
    // Never let that surface as an uncaught rejection — mirror the load-error
    // path and report a well-formed invalid result.
    const message = (err as Error)?.message ?? String(err);
    return {
      valid: false,
      issues: [
        {
          ruleId: 'PDFA:extract-error',
          severity: 'error',
          message: `The PDF structure could not be analysed: ${message}`,
        },
      ],
    };
  }

  // Object streams (/ObjStm) are forbidden in PDF/A (Pitfall 5). The full
  // cross-reference structure rules (ISO_19005_1:6.1.4/6.1.7/6.1.8) are out of
  // scope for the ~22-rule subset, so this is reported as an advisory warning
  // (it does not flip `valid`); the embedder emits useObjectStreams:false.
  if (containsObjectStream(pdfBytes)) {
    result.issues.push({
      ruleId: 'PDFA:object-stream',
      severity: 'warning',
      message:
        'The PDF uses object streams (/ObjStm), which are forbidden in PDF/A. ' +
        'Full cross-reference conformance is out of scope for this validator subset.',
    });
  }

  return result;
}

/** Advisory scan of the raw bytes for an object-stream marker. */
function containsObjectStream(pdfBytes: Uint8Array): boolean {
  // Scan as latin1 so byte values map 1:1 to chars; XMP/streams are binary-safe.
  return new TextDecoder('latin1').decode(pdfBytes).includes('/ObjStm');
}

export { evaluate, extractAllFacts };
