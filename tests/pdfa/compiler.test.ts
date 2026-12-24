/**
 * VALPDF-01 / VALPDF-05: build-time rule compilation provenance.
 *
 * Verifies that the generated rules module was produced from the vendored
 * veraPDF profile XML (verbatim test strings), carries the attribution header,
 * and contains the expected ZUGFeRD subset.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from '../../src/pdfa/rules.generated.js';
import { canParseExpr } from '../../src/pdfa/evaluator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const GEN_FILE = path.join(ROOT, 'src', 'pdfa', 'rules.generated.ts');
const PROFILE_1B = path.join(ROOT, 'scripts', 'verapdf-profiles', 'PDFA-1b-subset.xml');
const PROFILE_3B = path.join(ROOT, 'scripts', 'verapdf-profiles', 'PDFA-3b-subset.xml');

describe('rules.generated.ts (VALPDF-01)', () => {
  it('contains the compiled veraPDF rule subset (21 veraPDF rules)', () => {
    expect(RULES.length).toBe(21);
  });

  it('every rule carries id, clause, objectType, and a verbatim test', () => {
    for (const r of RULES) {
      expect(r.id).toMatch(/^ISO_19005_[13]:/);
      expect(r.clause).toBeTruthy();
      expect(r.objectType).toBeTruthy();
      expect(r.test.length).toBeGreaterThan(0);
    }
  });

  it('every compiled test expression parses with the mini-evaluator', () => {
    for (const r of RULES) {
      expect(canParseExpr(r.test), `rule ${r.id}: ${r.test}`).toBe(true);
    }
  });

  it('test strings match the vendored veraPDF profile XML verbatim', () => {
    const xml = fs.readFileSync(PROFILE_1B, 'utf-8') + fs.readFileSync(PROFILE_3B, 'utf-8');
    // sample a few load-bearing expressions verbatim from the XML
    const partRule = RULES.find((r) => r.id === 'ISO_19005_3:6.6.4:2');
    expect(partRule?.test).toBe('part == 3');
    expect(xml).toContain('<test>part == 3</test>');

    const afRule = RULES.find((r) => r.id === 'ISO_19005_3:6.8:3');
    expect(afRule?.test).toBe('AFRelationship != null');
    expect(xml).toContain('<test>AFRelationship != null</test>');

    const encRule = RULES.find((r) => r.id === 'ISO_19005_1:6.1.3:2');
    expect(encRule?.test).toBe('isEncrypted != true');
  });

  it('selects rules from both ISO 19005-1 (inherited) and ISO 19005-3', () => {
    expect(RULES.some((r) => r.specification === 'ISO_19005_1')).toBe(true);
    expect(RULES.some((r) => r.specification === 'ISO_19005_3')).toBe(true);
  });
});

describe('generated header attribution (VALPDF-05)', () => {
  it('the generated file header cites veraPDF + CC-BY-4.0', () => {
    const src = fs.readFileSync(GEN_FILE, 'utf-8');
    expect(src).toContain('veraPDF');
    expect(src).toContain('CC-BY-4.0');
    expect(src).toContain('veraPDF-validation-profiles');
    expect(src).toContain('AUTO-GENERATED');
  });
});
