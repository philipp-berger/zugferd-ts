/**
 * PDF/A-3b rule engine (VALPDF-02/03/04).
 *
 * Evaluates the compiled veraPDF rules (rules.generated.ts) over the pdf-lib
 * object model via the extractor adapters, then adds the ZUGFeRD-specific
 * checks that PDF/A-3b alone does not mandate but ZUGFeRD does (an embedded
 * associated XML file whose name matches fx:DocumentFileName).
 *
 * Output is mapped to the task's public result shape: { valid, issues }.
 */

import { RULES, type RuleDescriptor } from './rules.generated.js';
import { evalExpr, type PropertyBag } from './evaluator.js';
import { extractAllFacts, SINGLE_INSTANCE_TYPES, type ExtractedFacts } from './extractor.js';
import type { PdfaIssue, PdfaValidationResult } from './result.js';

/** Fill %1, %2 ... message slots with bag property values. */
function formatMessage(rule: RuleDescriptor, bag: PropertyBag | null): string {
  if (rule.errorArguments.length === 0 || bag == null) return rule.errorMessage;
  return rule.errorMessage.replace(/%(\d+)/g, (_m, n: string) => {
    const argName = rule.errorArguments[Number(n) - 1];
    if (argName == null) return _m;
    const v = bag[argName];
    return v == null ? '(absent)' : String(v);
  });
}

function issueFromRule(rule: RuleDescriptor, message: string): PdfaIssue {
  return {
    ruleId: rule.id,
    clause: rule.clause,
    severity: 'error',
    message,
  };
}

/**
 * Evaluate the compiled veraPDF rules over the extracted facts.
 * Returns one issue per failing (rule, instance) pair.
 */
function evaluateVeraPdfRules(facts: ExtractedFacts): PdfaIssue[] {
  const issues: PdfaIssue[] = [];

  for (const rule of RULES) {
    const bags = facts.byType[rule.objectType] ?? [];

    if (bags.length === 0) {
      // Single-instance object missing entirely → structural failure.
      // Multi-instance object with no instances → rule vacuously satisfied.
      if (SINGLE_INSTANCE_TYPES.has(rule.objectType)) {
        issues.push(
          issueFromRule(rule, `${rule.errorMessage} (no ${rule.objectType} present in PDF)`),
        );
      }
      continue;
    }

    for (const bag of bags) {
      let pass: boolean;
      try {
        pass = evalExpr(rule.test, bag);
      } catch (err) {
        // A grammar the evaluator cannot handle is a build-time error, but guard
        // at runtime too: report as a failure rather than crashing.
        issues.push(
          issueFromRule(
            rule,
            `Rule ${rule.id} could not be evaluated: ${(err as Error).message}`,
          ),
        );
        continue;
      }
      if (!pass) {
        issues.push(issueFromRule(rule, formatMessage(rule, bag)));
      }
    }
  }

  return issues;
}

/**
 * ZUGFeRD-specific checks beyond plain PDF/A-3b conformance.
 *
 * PDF/A-3b permits but does not require an embedded file; ZUGFeRD requires an
 * associated XML invoice. These checks fire on a plain PDF (where the veraPDF
 * embedded-file rules are vacuously satisfied) so that a non-ZUGFeRD PDF is
 * correctly reported invalid.
 */
function evaluateZugferdChecks(facts: ExtractedFacts): PdfaIssue[] {
  const issues: PdfaIssue[] = [];

  if (!facts.containsEmbeddedFile) {
    issues.push({
      ruleId: 'ZUGFeRD:embedded-file',
      severity: 'error',
      message:
        'No embedded file found: a ZUGFeRD PDF must contain an associated XML invoice in the EmbeddedFiles name tree.',
    });
  }

  if (!facts.containsAF) {
    issues.push({
      ruleId: 'ZUGFeRD:af-array',
      severity: 'error',
      message:
        'The document catalog does not contain a non-empty /AF array referencing the embedded invoice.',
    });
  }

  // fx:DocumentFileName must match the actual attachment name (when both exist).
  if (facts.containsEmbeddedFile && facts.xmp.present) {
    const declared = facts.xmp.documentFileName;
    const actual = facts.attachmentFilename;
    if (declared == null) {
      issues.push({
        ruleId: 'ZUGFeRD:fx:DocumentFileName',
        severity: 'error',
        message: 'XMP fx:DocumentFileName is absent; it must name the embedded invoice file.',
      });
    } else if (!facts.attachmentFilenames.includes(declared)) {
      // Cross-check against the SET of embedded names, not just index 0: a
      // multi-attachment PDF where factur-x.xml is not first must not flag a
      // spurious mismatch as long as some embedded file carries the declared name.
      issues.push({
        ruleId: 'ZUGFeRD:fx:DocumentFileName',
        severity: 'error',
        message: `XMP fx:DocumentFileName "${declared}" does not match any embedded file name${actual != null ? ` (e.g. "${actual}")` : ''}.`,
      });
    }
  }

  return issues;
}

export function evaluate(facts: ExtractedFacts): PdfaValidationResult {
  const issues = [...evaluateVeraPdfRules(facts), ...evaluateZugferdChecks(facts)];
  const valid = issues.every((i) => i.severity !== 'error');
  return { valid, issues };
}

export { extractAllFacts };
