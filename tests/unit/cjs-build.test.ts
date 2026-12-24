/** The built CommonJS bundle must load with require() and find its schemas. Needs `npm run build`. */
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { join } from 'path';
import { expect, it } from 'vitest';

it('require() loads the built package and validates an invoice', async () => {
  const { validateXml } = createRequire(import.meta.url)('../../dist/index.cjs');
  const xml = readFileSync(join(import.meta.dirname, '../golden/en16931/invoice.xml'), 'utf-8');
  expect((await validateXml(xml)).valid).toBe(true);
});
