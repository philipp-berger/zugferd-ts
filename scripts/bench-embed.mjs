// Benchmark: time to add ZUGFeRD data (embed CII XML + PDF/A-3b overlay) to a
// sample of N PDFs. Lower wall-clock is better.
//
//   node scripts/bench-embed.mjs [N] [--validate] [--mode=seq|pool] [--workers=K]
//
// Sealed benchmark: drives the public embed pipeline and verifies every output
// actually carries a retrievable factur-x.xml attachment. The thing under
// optimization is the embed/batch code in src (rebuilt into dist), NOT this file.

import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

// Directory of input PDFs to embed into. Override with the BENCH_DIR env var.
const SRC_DIR = process.env.BENCH_DIR;
if (!SRC_DIR) {
  console.error(
    'set BENCH_DIR=<dir-of-pdfs>  e.g.  BENCH_DIR=./samples node scripts/bench-embed.mjs 50 --validate --mode=pool',
  );
  process.exit(2);
}
const XML_PATH = new URL('../tests/golden/en16931/invoice.xml', import.meta.url);

const N = Number(process.argv[2]) || 20;
const VALIDATE = process.argv.includes('--validate');
const MODE = (process.argv.find((a) => a.startsWith('--mode=')) || '--mode=seq').split('=')[1];
const WORKERS =
  Number((process.argv.find((a) => a.startsWith('--workers=')) || '').split('=')[1]) ||
  Math.max(1, (await import('node:os')).cpus().length - 1);

const { embedXml, extractXml } = await import('../dist/index.js');

async function listPdfs(limit) {
  const all = (await readdir(SRC_DIR)).filter((f) => f.toLowerCase().endsWith('.pdf')).sort();
  return all.slice(0, limit).map((f) => path.join(SRC_DIR, f));
}

const xml = await readFile(XML_PATH, 'utf-8');
const pdfs = await listPdfs(N);
const outDir = path.join(tmpdir(), 'zugferd-bench-out');
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

async function processOne(p) {
  const bytes = await readFile(p);
  const out = await embedXml(bytes, xml);
  const outPath = path.join(outDir, path.basename(p));
  await writeFile(outPath, out);
  if (VALIDATE) {
    const got = await extractXml(out);
    if (!got || got.length < 100) throw new Error(`attachment missing/empty: ${p}`);
  }
  return out.length;
}

// --- run ---
const sizes = new Array(pdfs.length).fill(0);
const t0 = performance.now();

if (MODE === 'pool') {
  // bounded-concurrency in-process (event-loop overlap of async I/O)
  let i = 0;
  async function worker() {
    while (i < pdfs.length) {
      const idx = i++;
      sizes[idx] = await processOne(pdfs[idx]);
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
} else {
  for (let idx = 0; idx < pdfs.length; idx++) sizes[idx] = await processOne(pdfs[idx]);
}

const ms = performance.now() - t0;
const bytesOut = sizes.reduce((a, b) => a + b, 0);

// --- independent verification: every output must carry a valid attachment ---
let verified = 0;
for (const p of pdfs) {
  const out = await readFile(path.join(outDir, path.basename(p)));
  const got = await extractXml(out);
  if (got && got.length >= 100) verified++;
}
const result = {
  mode: MODE,
  workers: MODE === 'pool' ? WORKERS : 1,
  validate: VALIDATE,
  count: pdfs.length,
  total_ms: Math.round(ms),
  per_pdf_ms: +(ms / pdfs.length).toFixed(1),
  throughput_pdf_per_s: +((pdfs.length / ms) * 1000).toFixed(2),
  est_991_s: +(((ms / pdfs.length) * 991) / 1000).toFixed(1),
  out_bytes: bytesOut,
  verified_attachments: verified,
  ok: verified === pdfs.length,
};
console.log(JSON.stringify(result));
