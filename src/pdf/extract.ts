/**
 * extractXml — retrieve the embedded ZUGFeRD/Factur-X XML from a PDF.
 *
 * Walks the EmbeddedFiles name tree and returns the first entry whose name
 * matches a known ZUGFeRD filename, then falls back to the first .xml entry.
 */

import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFStream,
  PDFRawStream,
  PDFHexString,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';

/** Well-known ZUGFeRD/Factur-X XML attachment filenames (priority order). */
const KNOWN_FILENAMES = ['factur-x.xml', 'ZUGFeRD-invoice.xml', 'zugferd-invoice.xml'];

/**
 * Extract the embedded invoice XML from a ZUGFeRD/Factur-X PDF.
 *
 * Search order:
 * 1. Any entry whose name matches a known ZUGFeRD filename (case-insensitive).
 * 2. The first entry whose name ends with `.xml`.
 *
 * @throws if no embedded XML file is found.
 */
export async function extractXml(pdfBytes: Uint8Array): Promise<string> {
  const pdfDoc = await PDFDocument.load(pdfBytes);

  const namesDict = pdfDoc.catalog.lookup(PDFName.of('Names'), PDFDict);
  const embeddedFiles = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
  const nameArray = embeddedFiles.lookup(PDFName.of('Names'), PDFArray);

  // Collect all [name, fileSpecRef] pairs
  interface Entry {
    name: string;
    fileSpec: PDFDict;
  }
  const entries: Entry[] = [];
  for (let i = 0; i + 1 < nameArray.size(); i += 2) {
    const nameObj = nameArray.lookup(i) as PDFHexString | PDFString;
    const fileSpec = nameArray.lookup(i + 1, PDFDict);
    entries.push({ name: nameObj.decodeText(), fileSpec });
  }

  // Priority 1: known ZUGFeRD filenames
  for (const known of KNOWN_FILENAMES) {
    const entry = entries.find((e) => e.name.toLowerCase() === known.toLowerCase());
    if (entry) return decodeFileSpec(entry.fileSpec);
  }

  // Priority 2: first .xml entry
  const xmlEntry = entries.find((e) => e.name.toLowerCase().endsWith('.xml'));
  if (xmlEntry) return decodeFileSpec(xmlEntry.fileSpec);

  throw new Error('No embedded XML file found in PDF (checked EmbeddedFiles name tree)');
}

function decodeFileSpec(fileSpec: PDFDict): string {
  const ef = fileSpec.lookup(PDFName.of('EF'), PDFDict);
  const stream = ef.lookup(PDFName.of('F'), PDFStream) as PDFRawStream;
  const bytes = decodePDFRawStream(stream).decode();
  return new TextDecoder('utf-8').decode(bytes);
}
