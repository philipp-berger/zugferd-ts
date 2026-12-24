/**
 * Resolve the bundled schema asset directory in a way that works in BOTH the
 * dev (tsx, running from `src/`) and published (`dist/`) layouts.
 *
 * The vendored XSD / Schematron files are read at runtime via `readFileSync`.
 * They live in the package's top-level `schemas/` directory and are shipped via
 * the package.json `files` allow-list. Walking up from this module to the
 * nearest `package.json` finds the package root in either layout:
 *  - dev:       src/validator/asset-root.ts → … → <repo root>/package.json
 *  - published: dist/index.js (bundled)     → <pkg>/package.json
 */
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

let cachedRoot: string | null = null;

/** Find the package root (nearest ancestor directory containing package.json). */
export function packageRoot(): string {
  if (cachedRoot !== null) return cachedRoot;
  let dir = dirname(fileURLToPath(import.meta.url));
  // Walk up until package.json is found (bounded by filesystem root).
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(dir, 'package.json'))) {
      cachedRoot = dir;
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // Fallback: assume two levels up (dev src/validator layout).
  cachedRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  return cachedRoot;
}

/** Absolute path to the bundled `schemas/` directory. */
export function schemasDir(): string {
  return join(packageRoot(), 'schemas');
}
