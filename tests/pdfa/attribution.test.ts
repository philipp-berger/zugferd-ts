/**
 * VALPDF-05: veraPDF Consortium attribution present in NOTICE.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOTICE = path.join(__dirname, '..', '..', 'NOTICE');

describe('NOTICE veraPDF attribution (VALPDF-05)', () => {
  const notice = fs.readFileSync(NOTICE, 'utf-8');

  it('attributes the veraPDF Consortium', () => {
    expect(notice).toContain('veraPDF Consortium');
  });

  it('cites the veraPDF validation profiles source repo', () => {
    expect(notice).toContain('veraPDF-validation-profiles');
  });

  it('declares the CC-BY-4.0 licence for the rule data', () => {
    expect(notice).toContain('CC-BY-4.0');
  });
});
