/**
 * Structured validation result types (VALX-05).
 *
 * Shared by the XSD and Schematron validators so a caller gets one uniform
 * report regardless of which engine produced an issue.
 */

export type ValidationSeverity = 'error' | 'warning' | 'notice';

/** Which engine produced an issue. */
export type ValidationSource = 'xsd' | 'schematron';

export interface ValidationIssue {
  /** Rule id where known (Schematron assertId, e.g. 'BR-CO-10'); 'XSD' for schema errors. */
  ruleId?: string;
  severity: ValidationSeverity;
  message: string;
  /** 1-based line number in the validated document, when the engine reports it. */
  line?: number;
  source: ValidationSource;
}

export interface ValidationResult {
  /** True when there are zero `error`-severity issues. */
  valid: boolean;
  issues: ValidationIssue[];
}

/** Convenience: split issues by severity. */
export function summarize(issues: ValidationIssue[]): {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  notices: ValidationIssue[];
} {
  return {
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    notices: issues.filter((i) => i.severity === 'notice'),
  };
}
