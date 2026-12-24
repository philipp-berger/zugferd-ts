import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  // Gives the CJS build a working import.meta.url (used to find schemas/).
  shims: true,
  // Bundle pdf-lib (MIT) into dist so the published package is self-contained and
  // does not carry a `file:` dependency consumers cannot resolve. All other deps
  // stay external and resolve from the registry. pdf-lib attribution: see NOTICE.
  noExternal: ['pdf-lib'],
});
