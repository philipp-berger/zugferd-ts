/**
 * Unit tests for the veraPDF test-expression mini-evaluator (VALPDF-02).
 * Covers every grammar form found across the ZUGFeRD ~22-rule subset.
 */

import { describe, it, expect } from 'vitest';
import { evalExpr, canParseExpr } from '../../src/pdfa/evaluator.js';

describe('evalExpr — grammar forms', () => {
  it('prop != null (present)', () => {
    expect(evalExpr('AFRelationship != null', { AFRelationship: 'Alternative' })).toBe(true);
  });
  it('prop != null (absent)', () => {
    expect(evalExpr('AFRelationship != null', {})).toBe(false);
    expect(evalExpr('AFRelationship != null', { AFRelationship: null })).toBe(false);
  });

  it('prop == "literal"', () => {
    expect(evalExpr('conformance == "B"', { conformance: 'B' })).toBe(true);
    expect(evalExpr('conformance == "B"', { conformance: 'U' })).toBe(false);
  });

  it('prop == intLiteral (number and numeric-string)', () => {
    expect(evalExpr('part == 3', { part: 3 })).toBe(true);
    expect(evalExpr('part == 3', { part: '3' })).toBe(true);
    expect(evalExpr('part == 3', { part: 1 })).toBe(false);
  });

  it('prop != true', () => {
    expect(evalExpr('isEncrypted != true', { isEncrypted: false })).toBe(true);
    expect(evalExpr('isEncrypted != true', { isEncrypted: true })).toBe(false);
  });

  it('prop == false / prop == true', () => {
    expect(evalExpr('containsAA == false', { containsAA: false })).toBe(true);
    expect(evalExpr('containsAA == false', { containsAA: true })).toBe(false);
    expect(evalExpr('containsMetadata == true', { containsMetadata: true })).toBe(true);
    expect(evalExpr('containsMetadata == true', { containsMetadata: false })).toBe(false);
  });

  it('/regex/.test(prop) — valid MIME', () => {
    const t = '/^[-\\w+.]+\\/[-\\w+.]+$/.test(Subtype)';
    expect(evalExpr(t, { Subtype: 'text/xml' })).toBe(true);
    expect(evalExpr(t, { Subtype: 'application/xml' })).toBe(true);
    expect(evalExpr(t, { Subtype: 'notamime' })).toBe(false);
    expect(evalExpr(t, { Subtype: null })).toBe(false);
  });

  it('a && b — Subtype present AND valid MIME', () => {
    const t = 'Subtype != null && /^[-\\w+.]+\\/[-\\w+.]+$/.test(Subtype)';
    expect(evalExpr(t, { Subtype: 'text/xml' })).toBe(true);
    expect(evalExpr(t, { Subtype: null })).toBe(false);
    expect(evalExpr(t, { Subtype: 'bad' })).toBe(false);
  });

  it('a || b || ... — allowed action types', () => {
    const t = 'S == "GoTo" || S == "URI" || S == "Named"';
    expect(evalExpr(t, { S: 'GoTo' })).toBe(true);
    expect(evalExpr(t, { S: 'Named' })).toBe(true);
    expect(evalExpr(t, { S: 'JavaScript' })).toBe(false);
  });

  it('ternary — (isLinearized==true)?(firstPageID!=null):(lastID!=null)', () => {
    const t = '(isLinearized==true)?(firstPageID!=null):(lastID!=null)';
    // not linearized → else branch checks lastID
    expect(evalExpr(t, { isLinearized: false, lastID: true })).toBe(true);
    expect(evalExpr(t, { isLinearized: false, lastID: null })).toBe(false);
    // linearized → then branch checks firstPageID
    expect(evalExpr(t, { isLinearized: true, firstPageID: 'x' })).toBe(true);
    expect(evalExpr(t, { isLinearized: true, firstPageID: null })).toBe(false);
  });

  it('parenthesised sub-expression with && of OutputIntent ICC rule', () => {
    const t = '(deviceClass=="prtr"||deviceClass=="mntr") && version != null';
    expect(evalExpr(t, { deviceClass: 'mntr', version: '2.1.0' })).toBe(true);
    expect(evalExpr(t, { deviceClass: 'scnr', version: '2.1.0' })).toBe(false);
    expect(evalExpr(t, { deviceClass: 'mntr', version: null })).toBe(false);
  });

  it('font rule disjunction', () => {
    const t =
      'Subtype == "Type3" || Subtype == "Type0" || renderingMode == 3 || containsFontFile == true';
    expect(evalExpr(t, { Subtype: 'TrueType', renderingMode: 0, containsFontFile: true })).toBe(true);
    expect(evalExpr(t, { Subtype: 'Type0', renderingMode: 0, containsFontFile: false })).toBe(true);
    expect(evalExpr(t, { Subtype: 'TrueType', renderingMode: 0, containsFontFile: false })).toBe(false);
  });
});

describe('canParseExpr', () => {
  it('returns true for valid grammar', () => {
    expect(canParseExpr('part == 3')).toBe(true);
    expect(canParseExpr('AFRelationship != null')).toBe(true);
  });
  it('returns false for unsupported grammar', () => {
    expect(canParseExpr('part >= 3')).toBe(false);
    expect(canParseExpr('foo(bar)')).toBe(false);
  });
});
