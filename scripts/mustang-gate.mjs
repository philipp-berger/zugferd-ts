// Correctness oracle: cross-check embedded PDFs with the Mustangproject Java
// validator (authoritative ZUGFeRD reference impl). Validates a sample because
// each file costs ~2.5s of JVM time.
//
//   node scripts/mustang-gate.mjs <dir> [sampleCount]
//
// Gate passes when, for every sampled file, Mustang reports:
//   - "Parsed PDF:valid"           (PDF parses, attachment found, profile detected)
//   - pdf "isCompliant=true"       (PDF/A-3b structurally compliant)
// XML business-rule validity is intentionally ignored — it depends on the
// invoice payload, not on the embed process under test.

import { readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const pexec = promisify(execFile);
// Path to the Mustangproject CLI jar (Java). Required — set MUSTANG_JAR.
const JAR = process.env.MUSTANG_JAR;
if (!JAR) {
  console.error('set MUSTANG_JAR=<path-to-Mustang-CLI.jar>  (Java correctness oracle, dev-only)');
  process.exit(2);
}

const dir = process.argv[2];
const sample = Number(process.argv[3]) || 5;
if (!dir) {
  console.error('usage: node scripts/mustang-gate.mjs <dir> [sampleCount]');
  process.exit(2);
}

const files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith('.pdf')).sort();
// even spread across the set, not just the first N
const picks = [];
const step = Math.max(1, Math.floor(files.length / sample));
for (let i = 0; i < files.length && picks.length < sample; i += step) picks.push(files[i]);

async function validate(file) {
  const full = path.join(dir, file);
  // Mustang exits non-zero when overall status=invalid (e.g. XML business
  // rules), but stdout still carries the PDF/A verdict we care about.
  let out = '';
  try {
    const r = await pexec('java', ['-jar', JAR, '--action', 'validate', '--source', full], {
      maxBuffer: 64 * 1024 * 1024,
    });
    out = r.stdout + r.stderr;
  } catch (e) {
    out = (e.stdout || '') + (e.stderr || '');
    if (!out) return { file, pdfParsed: false, pdfCompliant: false, error: String(e.message).slice(0, 200), ok: false };
  }
  const pdfParsed = /Parsed PDF:valid/.test(out);
  const pdfCompliant = /flavour=3b\b/.test(out) && /isCompliant=true/.test(out);
  const profile = (out.match(/Profile:(\S+)/) || [])[1] || null;
  return { file, pdfParsed, pdfCompliant, profile, ok: pdfParsed && pdfCompliant };
}

const results = [];
for (const f of picks) results.push(await validate(f));

const passed = results.filter((r) => r.ok).length;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.file}  parsed=${r.pdfParsed} pdfa3b=${r.pdfCompliant} profile=${r.profile ?? '-'}${r.error ? ' err=' + r.error : ''}`);
}
console.log(JSON.stringify({ sampled: results.length, passed, ok: passed === results.length }));
process.exit(passed === results.length ? 0 : 1);
