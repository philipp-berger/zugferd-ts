// Build a self-generated blank PDF, embed the golden EN16931 CII, write it out.
// Safe to upload to public ZUGFeRD viewers — contains zero customer data.
import { readFile, writeFile } from 'node:fs/promises';
import { PDFDocument, rgb } from 'pdf-lib';
import { embedXml } from '../dist/index.js';

const xml = await readFile(new URL('../tests/golden/en16931/invoice.xml', import.meta.url), 'utf-8');

// minimal one-page PDF — NO text/font (StandardFonts are not embedded and would
// violate PDF/A-3b font-embedding). Vector-only visual marker keeps it compliant.
const doc = await PDFDocument.create();
const page = doc.addPage([595, 842]); // A4
page.drawRectangle({ x: 50, y: 740, width: 495, height: 60, color: rgb(0.2, 0.4, 0.8) });
page.drawRectangle({ x: 50, y: 60, width: 495, height: 8, color: rgb(0.85, 0.85, 0.85) });
const blank = await doc.save();

const out = await embedXml(blank, xml);
// Output path: first CLI arg, else SAMPLE_OUT env, else cwd default.
const outPath = process.argv[2] || process.env.SAMPLE_OUT || 'zugferd-ts-sample.pdf';
await writeFile(outPath, out);
console.log(JSON.stringify({ outPath, bytes: out.length }));
