/**
 * XMP /Metadata stream parsing for the PDF/A-3b validator.
 *
 * Extracts the feature-model facts the veraPDF MainXMPPackage / XMPPackage /
 * PDFAIdentification / ExtensionSchemaObject rules need: the xpacket header
 * attributes (bytes/encoding), pdfaid part/conformance + their namespace
 * prefixes, the fx:DocumentFileName cross-check value, and the extension-schema
 * field vocabulary.
 *
 * Uses fast-xml-parser (already a project dependency) for the RDF tree and falls
 * back to regex over the raw XMP string for the namespace-prefix checks, since
 * RDF/XML allows any prefix for a given namespace URI (Pitfall 1).
 */

import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { XMLParser } from 'fast-xml-parser';

const PDFAID_NS = 'http://www.aiim.org/pdfa/ns/id/';
const PDFA_EXTENSION_NS = 'http://www.aiim.org/pdfa/ns/extension/';
const PDFA_PROPERTY_NS = 'http://www.aiim.org/pdfa/ns/property#';
const FACTURX_NS = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
const FACTURX_NS_FRAGMENT = 'factur-x:pdfa';

/** Known Factur-X / ZUGFeRD extension-schema field vocabulary. */
const FACTURX_FIELD_VOCAB = new Set([
  'DocumentFileName',
  'DocumentType',
  'Version',
  'ConformanceLevel',
]);

export interface XmpExtensionSchema {
  /** field names declared in this extension schema block */
  fieldNames: string[];
  containsUndefinedFields: boolean;
}

export interface XmpFacts {
  /** true when a /Metadata stream was found and decoded */
  present: boolean;
  /** raw XMP text (UTF-8 decoded), or null when absent */
  raw: string | null;
  // XMPPackage facts
  bytes: string | null; // <?xpacket bytes="..."?>  → non-null = present (rule wants null)
  encoding: string | null; // <?xpacket encoding="..."?>
  documentFileName: string | null; // fx:DocumentFileName
  // MainXMPPackage facts
  containsPDFAIdentification: boolean;
  partPrefix: string | null;
  conformancePrefix: string | null;
  amdPrefix: string | null;
  // PDFAIdentification facts
  part: number | null;
  conformance: string | null;
  // ExtensionSchemaObject facts (one per extension-schema block)
  extensionSchemas: XmpExtensionSchema[];
}

function emptyXmpFacts(): XmpFacts {
  return {
    present: false,
    raw: null,
    bytes: null,
    encoding: null,
    documentFileName: null,
    containsPDFAIdentification: false,
    partPrefix: null,
    conformancePrefix: null,
    amdPrefix: null,
    part: null,
    conformance: null,
    extensionSchemas: [],
  };
}

/** Read and decode the catalog /Metadata stream as UTF-8 text. */
export function readXmpText(doc: PDFDocument): string | null {
  const metaRef = doc.catalog.get(PDFName.of('Metadata'));
  if (metaRef == null) return null;
  const stream = doc.context.lookup(metaRef);
  if (!(stream instanceof PDFStream)) return null;
  let bytes: Uint8Array;
  if (stream instanceof PDFRawStream) {
    bytes = decodePDFRawStream(stream).decode();
  } else {
    // Fallback: pull contents directly
    bytes = stream.getContents();
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** Find the prefix bound to a namespace URI in the raw XMP, or null. */
function findNamespacePrefix(raw: string, nsUri: string): string | null {
  // xmlns:PREFIX="nsUri"   (also matches default xmlns="nsUri" → empty prefix)
  const re = new RegExp(
    `xmlns(?::([A-Za-z_][\\w.-]*))?\\s*=\\s*["']${nsUri.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`,
  );
  const m = re.exec(raw);
  if (!m) return null;
  // default namespace (no prefix) → return empty string sentinel so callers see non-null
  return m[1] ?? '';
}

/**
 * Recursively collect all property values whose key matches the qualified name
 * `prefix:localName` (or the bare `localName` when `prefix` is the empty-string
 * default-namespace sentinel). Keying on the local name alone over-matches
 * elements/attributes from foreign namespaces (Pitfall 1), so the bound prefix
 * for the target namespace must be resolved by the caller and passed in.
 *
 * fast-xml-parser strips no prefixes (removeNSPrefix:false) and prefixes
 * attribute keys with `@_`, so the comparison is made against the key with any
 * leading `@_` removed.
 */
function collectByQName(
  node: unknown,
  prefix: string,
  localName: string,
  out: unknown[],
): void {
  if (node == null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectByQName(item, prefix, localName, out);
    return;
  }
  const want = prefix === '' ? localName : `${prefix}:${localName}`;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const qname = key.startsWith('@_') ? key.slice(2) : key;
    if (qname === want) {
      out.push(value);
    }
    collectByQName(value, prefix, localName, out);
  }
}

function firstScalar(values: unknown[]): string | null {
  for (const v of values) {
    if (v == null) continue;
    if (typeof v === 'object') {
      // fast-xml-parser wraps text under '#text' when attributes are present
      const text = (v as Record<string, unknown>)['#text'];
      if (text != null) return String(text);
      continue;
    }
    return String(v);
  }
  return null;
}

export function extractXmpFacts(doc: PDFDocument): XmpFacts {
  const raw = readXmpText(doc);
  if (raw == null) return emptyXmpFacts();

  const facts = emptyXmpFacts();
  facts.present = true;
  facts.raw = raw;

  // xpacket header attributes (rule wants both null/absent)
  const xpacketHeader = /<\?xpacket\s+begin[^?]*\?>/.exec(raw)?.[0] ?? '';
  facts.bytes = /\bbytes\s*=/.test(xpacketHeader) ? 'present' : null;
  facts.encoding = /\bencoding\s*=/.test(xpacketHeader) ? 'present' : null;

  // pdfaid namespace prefix. Gate identification on an actual *bound* prefix
  // (not raw.includes(PDFAID_NS), which over-matches the URI inside a comment,
  // CDATA, or an extension-schema namespaceURI declaration — Pitfall 1).
  const pdfaidPrefix = findNamespacePrefix(raw, PDFAID_NS);
  // pdfaid:part / :conformance / :amd share the pdfaid namespace
  facts.partPrefix = pdfaidPrefix;
  facts.conformancePrefix = pdfaidPrefix;
  facts.amdPrefix = pdfaidPrefix;

  // Parse the RDF tree for part / conformance / DocumentFileName / extension schema
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: false,
    parseTagValue: true,
  });
  let parsed: unknown = {};
  try {
    parsed = parser.parse(raw);
  } catch {
    // Malformed XMP: keep regex-derived facts, leave tree-derived facts null.
    return facts;
  }

  // pdfaid:part / :conformance, matched only within the bound pdfaid namespace.
  if (pdfaidPrefix != null) {
    const partVals: unknown[] = [];
    collectByQName(parsed, pdfaidPrefix, 'part', partVals);
    const partStr = firstScalar(partVals);
    facts.part = partStr == null ? null : Number(partStr);

    const confVals: unknown[] = [];
    collectByQName(parsed, pdfaidPrefix, 'conformance', confVals);
    facts.conformance = firstScalar(confVals);
  }

  // PDF/A identification is present only when the pdfaid namespace is actually
  // bound AND it carries a real part or conformance value (Pitfall 1): a bare
  // URI occurrence must not suppress the "missing identification" failure.
  facts.containsPDFAIdentification =
    pdfaidPrefix != null && (facts.part != null || facts.conformance != null);

  // fx:DocumentFileName, matched only within the bound Factur-X namespace.
  const fxPrefix = findNamespacePrefix(raw, FACTURX_NS);
  if (fxPrefix != null) {
    const dfnVals: unknown[] = [];
    collectByQName(parsed, fxPrefix, 'DocumentFileName', dfnVals);
    facts.documentFileName = firstScalar(dfnVals);
  }

  // Extension schemas: collect pdfaSchema:property → pdfaProperty:name field names
  // grouped per pdfaExtension:schemas block. For the subset, validate every
  // declared property name against the known Factur-X vocabulary.
  const extPrefix = findNamespacePrefix(raw, PDFA_EXTENSION_NS);
  const propPrefix = findNamespacePrefix(raw, PDFA_PROPERTY_NS);
  const schemaBlocks: unknown[] = [];
  if (extPrefix != null) collectByQName(parsed, extPrefix, 'schemas', schemaBlocks);
  for (const block of schemaBlocks) {
    const names: unknown[] = [];
    if (propPrefix != null) collectByQName(block, propPrefix, 'name', names);
    const fieldNames = names
      .map((n) => firstScalar([n]))
      .filter((n): n is string => n != null);
    if (fieldNames.length === 0) continue;
    const containsUndefinedFields = fieldNames.some((n) => !FACTURX_FIELD_VOCAB.has(n));
    facts.extensionSchemas.push({ fieldNames, containsUndefinedFields });
  }

  return facts;
}

export { FACTURX_NS_FRAGMENT, FACTURX_FIELD_VOCAB };
