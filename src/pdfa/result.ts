/**
 * Structured result types for the PDF/A-3b structural validator (VALPDF-02).
 *
 * Echoes the shape of the XML validator's ValidationResult (src/validator/types.ts)
 * — `{ valid, issues }` — but uses a PDF/A-specific issue type so the result can
 * carry the veraPDF clause id and the rule id alongside each finding.
 */

export type PdfaSeverity = 'error' | 'warning' | 'notice';

export interface PdfaIssue {
  /** Rule id, e.g. 'ISO_19005_3:6.8:3' or a ZUGFeRD custom check id. */
  ruleId: string;
  /** ISO 19005 clause (e.g. '6.8'), when the rule carries one. */
  clause?: string;
  severity: PdfaSeverity;
  message: string;
}

export interface PdfaValidationResult {
  /** True when there are zero `error`-severity issues. */
  valid: boolean;
  issues: PdfaIssue[];
}
