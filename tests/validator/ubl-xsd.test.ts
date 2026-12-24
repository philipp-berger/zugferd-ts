/**
 * UBL 2.1 XSD validation tests (VALX-02).
 *
 * Positive: the real UBL goldens (serializer output) validate clean.
 * Negative: a structurally broken UBL doc is rejected — this is the Pitfall-4
 * guard proving the schema is actually loaded and enforcing (a misconfigured
 * preload would make everything "valid").
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { validateUblXml } from '../../src/validator/ubl-xsd.js';

const read = (p: string) => fs.readFileSync(path.join(__dirname, p), 'utf-8');

describe('UBL XSD validation (VALX-02)', () => {
  it('validates the UBL Invoice golden as schema-valid', async () => {
    const xml = read('../golden/ubl/invoice.xml');
    const result = await validateUblXml(xml);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  }, 30000);

  it('validates the UBL CreditNote golden as schema-valid', async () => {
    const xml = read('../golden/ubl/creditnote.xml');
    const result = await validateUblXml(xml);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  }, 30000);

  it('rejects a UBL doc with an unknown element (Pitfall-4 enforcement guard)', async () => {
    const valid = read('../golden/ubl/invoice.xml');
    // Inject an element the UBL Invoice schema does not allow, right after the
    // root open tag — must produce a schema violation.
    const broken = valid.replace(
      /(<(?:\w+:)?Invoice[^>]*>)/,
      '$1<cbc:NotARealUblElement>x</cbc:NotARealUblElement>',
    );
    expect(broken).not.toBe(valid);
    const result = await validateUblXml(broken);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  }, 30000);
});
