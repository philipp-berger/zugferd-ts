# Dev scripts

Maintainer-only tooling. Not shipped in the published package (`scripts/` is
excluded from the npm `files` allowlist). All paths are parametrized — no
machine-specific defaults. Run after `npm run build` (scripts import `../dist`).

## Pure-JS (no external deps)

| Script | What | Run |
|---|---|---|
| `make-sample.mjs` | Blank vector-only PDF + embedded golden EN16931 CII. Zero customer data — safe to upload to public ZUGFeRD viewers. | `node scripts/make-sample.mjs [out.pdf]` |
| `make-valid-sample.mjs` | Builds a complete EN16931 invoice via the lib, serializes CII, embeds, validates with the bundled pure-JS tooling. Optional Java cross-check (see below). | `node scripts/make-valid-sample.mjs [out.pdf]` |
| `bench-embed.mjs` | Embed-throughput benchmark over a directory of PDFs; verifies every output carries a retrievable `factur-x.xml`. | `BENCH_DIR=./pdfs node scripts/bench-embed.mjs [N] [--validate] [--mode=seq\|pool] [--workers=K]` |
| `generate-golden.ts` | Regenerate the `tests/golden/**` fixtures. | `npx tsx scripts/generate-golden.ts` |
| `compile-verapdf-rules.ts` | Compile veraPDF XML profiles → `src/pdfa/rules.generated.ts`. | `npx tsx scripts/compile-verapdf-rules.ts` |
| `validate-xrechnung-ci.mjs` | KoSIT XRechnung BR-DE Schematron gate (dev/CI; saxon-js). | `node scripts/validate-xrechnung-ci.mjs [cii.xml]` |

## Optional Java cross-check (Mustangproject)

`mustang-gate.mjs` and the cross-check in `make-valid-sample.mjs` use the
Mustangproject CLI as an authoritative reference oracle. This needs a JVM and the
Mustang CLI jar — **purely optional dev verification**, never a runtime dependency
(the library itself is zero-JVM). Point `MUSTANG_JAR` at the jar to enable:

```bash
export MUSTANG_JAR=/path/to/Mustang-CLI.jar
node scripts/mustang-gate.mjs <dir-of-pdfs> [sampleCount]   # ~2.5s/file (JVM)
node scripts/make-valid-sample.mjs out.pdf                  # now also Java-validates
```

Without `MUSTANG_JAR`, `make-valid-sample.mjs` still runs the full pure-JS path
and just skips the Java step; `mustang-gate.mjs` exits with usage.
