/**
 * pdf-lib → PropertyBag[] adapters for the PDF/A-3b validator (VALPDF-02/03/04).
 *
 * Each veraPDF feature-model @object type has one adapter returning a
 * `PropertyBag[]`. Multi-instance object types (EmbeddedFile, CosFileSpecification,
 * PDAction, PDNamedAction, PDFont, ExtensionSchemaObject) may return many bags
 * or an empty array; single-instance types (CosDocument, CosTrailer, PDDocument,
 * PDMetadata, XMPPackage, MainXMPPackage, PDFAIdentification, ICCOutputProfile)
 * return exactly one bag when the structure exists and an empty array otherwise.
 *
 * Indirect references are always resolved with `.lookup(type)` (not `.get()`),
 * per the patterns in src/pdf/extract.ts and src/pdf/embedder.ts (Pitfall 3).
 */

import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFStream,
  PDFRawStream,
  PDFRef,
  PDFString,
  PDFHexString,
  decodePDFRawStream,
} from 'pdf-lib';
import type { PropertyBag } from './evaluator.js';
import { extractXmpFacts, type XmpFacts } from './xmp-parser.js';

/** Single-instance object types: an empty bag array means a structural failure. */
export const SINGLE_INSTANCE_TYPES = new Set([
  'CosDocument',
  'CosTrailer',
  'PDDocument',
  'PDMetadata',
  'XMPPackage',
  'MainXMPPackage',
  'PDFAIdentification',
  'ICCOutputProfile',
]);

function nameToString(v: unknown): string | null {
  if (v == null) return null;
  // PDFName serialises as "/Foo" with PDF name-escapes (#XX) for special chars,
  // e.g. a MIME type "application/xml" is stored as "/application#2Fxml".
  // Strip the leading slash and decode the #XX escapes back to characters.
  return v
    .toString()
    .replace(/^\//, '')
    .replace(/#([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Safe indirect-ref resolution: pdf-lib's `dict.lookup(name, PDFType)` THROWS
 * when the key is absent (the resolved value is `undefined`, which fails the
 * type assertion). This resolves the value first and only returns it when the
 * supplied type-guard accepts it, else null. (pdf-lib's PDFDict/PDFArray have
 * non-public constructors, so a guard predicate is used instead of a ctor.)
 */
function lookupAs<T>(
  container: PDFDict | PDFArray,
  key: PDFName | number,
  guard: (v: unknown) => v is T,
): T | null {
  const resolved =
    typeof key === 'number'
      ? (container as PDFArray).lookup(key)
      : (container as PDFDict).lookup(key);
  return guard(resolved) ? resolved : null;
}

const isDict = (v: unknown): v is PDFDict => v instanceof PDFDict;
const isArray = (v: unknown): v is PDFArray => v instanceof PDFArray;
const isStream = (v: unknown): v is PDFStream => v instanceof PDFStream;

// ─── CosDocument (trailer /ID) ────────────────────────────────────────────────

function extractCosDocument(doc: PDFDocument): PropertyBag[] {
  const id = doc.context.trailerInfo.ID;
  const lastID = id != null;
  return [{ isLinearized: false, firstPageID: null, lastID }];
}

// ─── CosTrailer (encryption) ──────────────────────────────────────────────────

function extractCosTrailer(doc: PDFDocument): PropertyBag[] {
  const isEncrypted = doc.context.trailerInfo.Encrypt != null;
  return [{ isEncrypted }];
}

// ─── PDDocument (catalog AA / Metadata) ───────────────────────────────────────

function extractPDDocument(doc: PDFDocument): PropertyBag[] {
  const containsAA = doc.catalog.get(PDFName.of('AA')) != null;
  const containsMetadata = doc.catalog.get(PDFName.of('Metadata')) != null;
  return [{ containsAA, containsMetadata }];
}

// ─── PDMetadata (catalog metadata Filter) ─────────────────────────────────────

function extractPDMetadata(doc: PDFDocument): PropertyBag[] {
  const metaRef = doc.catalog.get(PDFName.of('Metadata'));
  if (metaRef == null) return [];
  const stream = doc.context.lookup(metaRef);
  if (!(stream instanceof PDFStream)) return [];
  const filter = stream.dict.get(PDFName.of('Filter'));
  return [{ isCatalogMetadata: true, Filter: filter == null ? null : 'present' }];
}

// ─── XMPPackage / MainXMPPackage / PDFAIdentification (shared XMP facts) ───────

function extractXMPPackage(xmp: XmpFacts, attachmentFilename: string | null): PropertyBag[] {
  if (!xmp.present) return [];
  return [
    {
      bytes: xmp.bytes,
      encoding: xmp.encoding,
      documentFileName: xmp.documentFileName,
      attachmentFilename,
    },
  ];
}

function extractMainXMPPackage(xmp: XmpFacts): PropertyBag[] {
  if (!xmp.present) return [];
  return [
    {
      containsPDFAIdentification: xmp.containsPDFAIdentification,
      partPrefix: xmp.partPrefix,
      conformancePrefix: xmp.conformancePrefix,
      amdPrefix: xmp.amdPrefix,
    },
  ];
}

function extractPDFAIdentification(xmp: XmpFacts): PropertyBag[] {
  // PDFAIdentification exists only when the pdfaid schema is present
  if (!xmp.present || !xmp.containsPDFAIdentification) return [];
  return [{ part: xmp.part, conformance: xmp.conformance }];
}

function extractExtensionSchemas(xmp: XmpFacts): PropertyBag[] {
  if (!xmp.present) return [];
  return xmp.extensionSchemas.map((s) => ({
    containsUndefinedFields: s.containsUndefinedFields,
  }));
}

// ─── EmbeddedFiles name tree traversal (shared by EmbeddedFile + FileSpec) ─────

interface FileSpecEntry {
  name: string;
  fileSpec: PDFDict;
  fileSpecRef: PDFRef | null;
}

/**
 * Walk one node of the EmbeddedFiles name tree, appending its filespecs.
 * A name-tree node carries either a /Names leaf array OR intermediate /Kids
 * (PDF 7.9.6); a tree split into /Kids has no /Names at the root, so the /Kids
 * branch must be recursed into — reading /Names only would miss every filespec
 * and yield a spurious "no embedded file" error on a valid invoice.
 * `seen` guards against a malformed self-referential /Kids cycle.
 */
function collectNameTreeNode(
  node: PDFDict,
  entries: FileSpecEntry[],
  seen: Set<PDFDict>,
): void {
  if (seen.has(node)) return;
  seen.add(node);

  const nameArray = lookupAs(node, PDFName.of('Names'), isArray);
  if (nameArray != null) {
    for (let i = 0; i + 1 < nameArray.size(); i += 2) {
      const nameObj = nameArray.lookup(i);
      const name =
        nameObj instanceof PDFHexString || nameObj instanceof PDFString
          ? nameObj.decodeText()
          : String(nameObj);
      const rawRef = nameArray.get(i + 1);
      const fileSpec = lookupAs(nameArray, i + 1, isDict);
      if (fileSpec == null) continue;
      entries.push({
        name,
        fileSpec,
        fileSpecRef: rawRef instanceof PDFRef ? rawRef : null,
      });
    }
    return;
  }

  const kids = lookupAs(node, PDFName.of('Kids'), isArray);
  if (kids == null) return;
  for (let i = 0; i < kids.size(); i++) {
    const kid = lookupAs(kids, i, isDict);
    if (kid != null) collectNameTreeNode(kid, entries, seen);
  }
}

function collectFileSpecs(doc: PDFDocument): FileSpecEntry[] {
  const entries: FileSpecEntry[] = [];
  const namesDict = lookupAs(doc.catalog, PDFName.of('Names'), isDict);
  if (namesDict == null) return entries;
  const efDict = lookupAs(namesDict, PDFName.of('EmbeddedFiles'), isDict);
  if (efDict == null) return entries;

  collectNameTreeNode(efDict, entries, new Set<PDFDict>());
  return entries;
}

/** The set of filespec refs referenced from the catalog /AF array. */
function catalogAfRefs(doc: PDFDocument): Set<string> {
  const refs = new Set<string>();
  const af = lookupAs(doc.catalog, PDFName.of('AF'), isArray);
  if (af == null) return refs;
  for (let i = 0; i < af.size(); i++) {
    const r = af.get(i);
    if (r instanceof PDFRef) refs.add(r.toString());
  }
  return refs;
}

function extractEmbeddedFiles(doc: PDFDocument): PropertyBag[] {
  const bags: PropertyBag[] = [];
  for (const entry of collectFileSpecs(doc)) {
    const ef = lookupAs(entry.fileSpec, PDFName.of('EF'), isDict);
    let subtype: string | null = null;
    if (ef != null) {
      const fStream = lookupAs(ef, PDFName.of('F'), isStream);
      if (fStream != null) {
        const st = fStream.dict.get(PDFName.of('Subtype'));
        subtype = nameToString(st);
      }
    }
    bags.push({ Subtype: subtype });
  }
  return bags;
}

function extractCosFileSpecifications(doc: PDFDocument): PropertyBag[] {
  const afRefs = catalogAfRefs(doc);
  const bags: PropertyBag[] = [];
  for (const entry of collectFileSpecs(doc)) {
    const afRel = nameToString(entry.fileSpec.get(PDFName.of('AFRelationship')));
    const isAssociatedFile =
      entry.fileSpecRef != null && afRefs.has(entry.fileSpecRef.toString());
    bags.push({
      AFRelationship: afRel,
      isAssociatedFile,
      // carry the embedded file name for the ZUGFeRD presence/cross-check
      F: nameToString(entry.fileSpec.get(PDFName.of('F'))) ?? entry.name,
      UF: nameToString(entry.fileSpec.get(PDFName.of('UF'))),
      name: entry.name,
    });
  }
  return bags;
}

// ─── Actions (catalog /OpenAction + page /Annots[n]/A) ───────────────────────

function collectActionDicts(doc: PDFDocument): PDFDict[] {
  const actions: PDFDict[] = [];
  const seen = new Set<PDFDict>();

  const pushAction = (val: unknown): void => {
    let dict: PDFDict | null = null;
    if (val instanceof PDFRef) {
      const resolved = doc.context.lookup(val);
      if (resolved instanceof PDFDict) dict = resolved;
    } else if (val instanceof PDFDict) {
      dict = val;
    }
    if (dict != null && !seen.has(dict)) {
      seen.add(dict);
      actions.push(dict);
      // Follow /Next chains (single or array)
      const next = dict.get(PDFName.of('Next'));
      if (next instanceof PDFArray) {
        for (let i = 0; i < next.size(); i++) pushAction(next.get(i));
      } else if (next != null) {
        pushAction(next);
      }
    }
  };

  pushAction(doc.catalog.get(PDFName.of('OpenAction')));

  for (const page of doc.getPages()) {
    const annots = page.node.get(PDFName.of('Annots'));
    if (annots instanceof PDFArray) {
      for (let i = 0; i < annots.size(); i++) {
        const annot = doc.context.lookup(annots.get(i));
        if (annot instanceof PDFDict) {
          pushAction(annot.get(PDFName.of('A')));
        }
      }
    }
  }
  return actions;
}

function extractPDActions(doc: PDFDocument): PropertyBag[] {
  return collectActionDicts(doc).map((a) => ({
    S: nameToString(a.get(PDFName.of('S'))),
  }));
}

function extractPDNamedActions(doc: PDFDocument): PropertyBag[] {
  const bags: PropertyBag[] = [];
  for (const a of collectActionDicts(doc)) {
    const s = nameToString(a.get(PDFName.of('S')));
    if (s === 'Named') {
      bags.push({ N: nameToString(a.get(PDFName.of('N'))) });
    }
  }
  return bags;
}

// ─── Fonts (page /Resources/Font → FontDescriptor FontFile*) ─────────────────

function extractPDFonts(doc: PDFDocument): PropertyBag[] {
  const bags: PropertyBag[] = [];
  for (const page of doc.getPages()) {
    const resources = lookupAs(page.node, PDFName.of('Resources'), isDict);
    if (resources == null) continue;
    const fontDict = lookupAs(resources, PDFName.of('Font'), isDict);
    if (fontDict == null) continue;
    for (const [, fontRef] of fontDict.entries()) {
      const font = doc.context.lookup(fontRef);
      if (!(font instanceof PDFDict)) continue;
      const subtype = nameToString(font.get(PDFName.of('Subtype')));
      const descriptor = lookupAs(font, PDFName.of('FontDescriptor'), isDict);
      const containsFontFile =
        descriptor != null &&
        (descriptor.get(PDFName.of('FontFile')) != null ||
          descriptor.get(PDFName.of('FontFile2')) != null ||
          descriptor.get(PDFName.of('FontFile3')) != null);
      bags.push({ Subtype: subtype, renderingMode: 0, containsFontFile });
    }
  }
  return bags;
}

// ─── ICC OutputProfile (OutputIntents[0]/DestOutputProfile header bytes) ──────

function extractICCOutputProfile(doc: PDFDocument): PropertyBag[] {
  const outputIntents = lookupAs(doc.catalog, PDFName.of('OutputIntents'), isArray);
  if (outputIntents == null || outputIntents.size() === 0) return [];
  const intent = lookupAs(outputIntents, 0, isDict);
  if (intent == null) return [];
  const dest = intent.get(PDFName.of('DestOutputProfile'));
  if (dest == null) return [];
  const stream = doc.context.lookup(dest);
  if (!(stream instanceof PDFStream)) return [];

  let bytes: Uint8Array;
  if (stream instanceof PDFRawStream) {
    bytes = decodePDFRawStream(stream).decode();
  } else {
    bytes = stream.getContents();
  }
  if (bytes.length < 24) {
    // Present but unparseable header → report version null so the rule fails.
    return [{ deviceClass: null, colorSpace: null, version: null }];
  }
  // ICC header (ICC.1 spec): version major at offset 8; deviceClass at 12..15;
  // colorSpace at 16..19. veraPDF uses the device-class signature string.
  const ascii = (o: number, len: number): string =>
    new TextDecoder('latin1').decode(bytes.subarray(o, o + len));
  const deviceClass = ascii(12, 4);
  const colorSpace = ascii(16, 4);
  const versionMajor = bytes[8];
  const version = `${versionMajor}.0.0`;
  return [{ deviceClass, colorSpace, version }];
}

// ─── Aggregate ───────────────────────────────────────────────────────────────

/** AFRelationship values that mark a filespec as the primary invoice attachment. */
const PRIMARY_AF_RELATIONSHIPS = new Set(['Alternative', 'Source']);

/**
 * Pick the attachment name to advertise for the fx:DocumentFileName cross-check.
 * Prefer the filespec carrying an AFRelationship of Alternative/Source (the
 * ZUGFeRD invoice payload); fall back to the first filespec. This avoids a
 * spurious mismatch on a multi-attachment PDF where factur-x.xml is not index 0.
 */
function preferredAttachmentName(fileSpecs: FileSpecEntry[]): string | null {
  if (fileSpecs.length === 0) return null;
  const primary = fileSpecs.find((e) => {
    const afRel = nameToString(e.fileSpec.get(PDFName.of('AFRelationship')));
    return afRel != null && PRIMARY_AF_RELATIONSHIPS.has(afRel);
  });
  return (primary ?? fileSpecs[0]).name;
}

export interface ExtractedFacts {
  byType: Record<string, PropertyBag[]>;
  xmp: XmpFacts;
  /** preferred embedded attachment name (AFRelationship-aware), for the
   *  fx:DocumentFileName check */
  attachmentFilename: string | null;
  /** the full set of embedded file names, so the fx:DocumentFileName check can
   *  accept a match against any attachment in a multi-attachment PDF */
  attachmentFilenames: string[];
  /** whether the catalog /AF array is present and non-empty */
  containsAF: boolean;
  /** whether at least one embedded file exists in the EmbeddedFiles name tree */
  containsEmbeddedFile: boolean;
}

export function extractAllFacts(doc: PDFDocument): ExtractedFacts {
  const xmp = extractXmpFacts(doc);
  const fileSpecs = collectFileSpecs(doc);
  const attachmentFilename = preferredAttachmentName(fileSpecs);
  const attachmentFilenames = fileSpecs.map((e) => e.name);
  const afRefs = catalogAfRefs(doc);

  const byType: Record<string, PropertyBag[]> = {
    CosDocument: extractCosDocument(doc),
    CosTrailer: extractCosTrailer(doc),
    PDDocument: extractPDDocument(doc),
    PDMetadata: extractPDMetadata(doc),
    XMPPackage: extractXMPPackage(xmp, attachmentFilename),
    MainXMPPackage: extractMainXMPPackage(xmp),
    PDFAIdentification: extractPDFAIdentification(xmp),
    ExtensionSchemaObject: extractExtensionSchemas(xmp),
    EmbeddedFile: extractEmbeddedFiles(doc),
    CosFileSpecification: extractCosFileSpecifications(doc),
    PDAction: extractPDActions(doc),
    PDNamedAction: extractPDNamedActions(doc),
    PDFont: extractPDFonts(doc),
    ICCOutputProfile: extractICCOutputProfile(doc),
  };

  return {
    byType,
    xmp,
    attachmentFilename,
    attachmentFilenames,
    containsAF: afRefs.size > 0,
    containsEmbeddedFile: fileSpecs.length > 0,
  };
}
