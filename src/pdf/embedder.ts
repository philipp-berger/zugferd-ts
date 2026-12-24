/**
 * embedXml — attach a ZUGFeRD/Factur-X XML file to a PDF and apply
 * the PDF/A-3b structural overlay (MarkInfo, StructTreeRoot, OutputIntent,
 * XMP metadata, trailer /ID).
 *
 * Recipe verified against node-zugferd 0.1.1-beta.1 (MIT, github.com/jslno/node-zugferd).
 */

import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFHexString,
  PDFNumber,
  PDFArray,
  PDFDict,
  AFRelationship,
} from 'pdf-lib';
import crypto from 'node:crypto';
import { ZugferdProfile } from '../model/invoice.js';
import { SRGB_ICC_BASE64 } from './icc-profile.js';

// ─── Public option types ──────────────────────────────────────────────────────

export interface EmbedOptions {
  /** Attachment filename. Default: 'factur-x.xml'. Must match fx:DocumentFileName in XMP. */
  filename?: string;
  /** ZUGFeRD profile (drives fx:ConformanceLevel). */
  profile?: ZugferdProfile;
  /** Override fx:ConformanceLevel directly (profile takes precedence if both given). */
  conformanceLevel?: string;
  /** pdf:Producer XMP field. Default: 'zugferd-ts'. */
  producer?: string;
  /** xmp:CreatorTool XMP field. Default: 'zugferd-ts'. */
  creator?: string;
  /** fx:DocumentType XMP field. Default: 'INVOICE'. */
  documentType?: string;
}

// ─── Profile → XMP conformance level mapping ─────────────────────────────────

const PROFILE_CONFORMANCE: Record<ZugferdProfile, string> = {
  [ZugferdProfile.MINIMUM]: 'MINIMUM',
  [ZugferdProfile.BASICWL]: 'BASIC WL',
  [ZugferdProfile.BASIC]: 'BASIC',
  [ZugferdProfile.EN16931]: 'EN 16931',
  [ZugferdProfile.EXTENDED]: 'EXTENDED',
  [ZugferdProfile.XRECHNUNG]: 'XRECHNUNG',
};

// ─── Main API ─────────────────────────────────────────────────────────────────

/**
 * Embed a ZUGFeRD/Factur-X XML string into an existing PDF and apply the
 * PDF/A-3b structural overlay required for ZUGFeRD conformance.
 *
 * The source PDF should already be PDF/A-1b or PDF/A-3b (font-embedded, etc.)
 * for full conformance. This function adds the ZUGFeRD-specific overlay only;
 * it does not retrofit arbitrary PDFs to full PDF/A-3b compliance.
 *
 * @throws if profile is XRECHNUNG (XML-only profile; no PDF container).
 */
export async function embedXml(
  pdfBytes: Uint8Array,
  xmlString: string,
  opts: EmbedOptions = {},
): Promise<Uint8Array> {
  const {
    filename = 'factur-x.xml',
    profile,
    conformanceLevel,
    producer = 'zugferd-ts',
    creator = 'zugferd-ts',
    documentType = 'INVOICE',
  } = opts;

  if (profile === ZugferdProfile.XRECHNUNG) {
    throw new Error(
      'XRECHNUNG is an XML-only profile; it does not use a PDF container. ' +
        'Use serializeToXml() directly.',
    );
  }

  // Resolve fx:ConformanceLevel: profile wins over conformanceLevel opt
  const fxConformance =
    profile != null
      ? PROFILE_CONFORMANCE[profile]
      : (conformanceLevel ?? 'EN 16931');

  const now = new Date();

  // Step 1 — Load (updateMetadata:false prevents pdf-lib overwriting Info dict)
  const pdfDoc = await PDFDocument.load(pdfBytes, { updateMetadata: false });

  // Step 2 — Attach XML
  // pdf-lib handles: EmbeddedFiles name-tree registration + catalog /AF array
  await pdfDoc.attach(Buffer.from(xmlString, 'utf-8'), filename, {
    mimeType: 'application/xml',
    description: 'Factur-X',
    creationDate: now,
    modificationDate: now,
    afRelationship: AFRelationship.Alternative,
  });

  // Step 3 — Trailer /ID (SHA-256 of filename + timestamp)
  const hash = crypto.createHash('SHA256').update(filename + now.toISOString()).digest();
  const hex = Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const id = PDFHexString.of(hex);
  pdfDoc.context.trailerInfo.ID = pdfDoc.context.obj([id, id]);

  // Step 4 — MarkInfo
  pdfDoc.catalog.set(PDFName.of('MarkInfo'), pdfDoc.context.obj({ Marked: true }));

  // Step 5 — StructTreeRoot
  const structRoot = pdfDoc.context.register(
    pdfDoc.context.obj({ Type: PDFName.of('StructTreeRoot') }),
  );
  pdfDoc.catalog.set(PDFName.of('StructTreeRoot'), structRoot);

  // Step 6 — Fix link annotation print flags (bit 3 = Print)
  for (const page of pdfDoc.getPages()) {
    const annots = page.node.get(PDFName.of('Annots'));
    if (annots instanceof PDFArray) {
      for (let i = 0; i < annots.size(); i++) {
        const annot = page.node.context.lookup(annots.get(i));
        if (!(annot instanceof PDFDict)) continue;
        if (annot.get(PDFName.of('Subtype')) === PDFName.of('Link')) {
          const f = annot.get(PDFName.of('F'));
          annot.set(
            PDFName.of('F'),
            PDFNumber.of((f instanceof PDFNumber ? f.asNumber() : 0) | 4),
          );
        }
      }
    }
  }

  // Step 7 — sRGB ICC OutputIntent (N:3 = RGB components; GTS_PDFA1)
  const profile_bytes = new Uint8Array(
    [...atob(SRGB_ICC_BASE64)].map((c) => c.charCodeAt(0)),
  );
  const profileRef = pdfDoc.context.register(
    pdfDoc.context.stream(profile_bytes, { N: 3, Length: profile_bytes.length }),
  );
  const outputIntentRef = pdfDoc.context.register(
    pdfDoc.context.obj({
      Type: 'OutputIntent',
      S: 'GTS_PDFA1',
      OutputConditionIdentifier: PDFString.of('sRGB'),
      DestOutputProfile: profileRef,
    }),
  );
  pdfDoc.catalog.set(
    PDFName.of('OutputIntents'),
    pdfDoc.context.obj([outputIntentRef]),
  );

  // Step 8 — XMP metadata stream
  // IMPORTANT: encode to UTF-8 bytes FIRST (BOM = 3 bytes, not 1 JS char).
  const xmpString = buildXmpPacket({
    filename,
    fxConformance,
    documentType,
    producer,
    creator,
    now,
  });
  const xmpBytes = new TextEncoder().encode(xmpString);
  const metadataRef = pdfDoc.context.register(
    pdfDoc.context.stream(xmpBytes, { Type: 'Metadata', Subtype: 'XML' }),
  );
  pdfDoc.catalog.set(PDFName.of('Metadata'), metadataRef);

  // Save — useObjectStreams:false required for PDF/A (object streams forbidden)
  return pdfDoc.save({ useObjectStreams: false });
}

// ─── XMP packet builder ───────────────────────────────────────────────────────

interface XmpParams {
  filename: string;
  fxConformance: string;
  documentType: string;
  producer: string;
  creator: string;
  now: Date;
}

function isoDate(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, '+00:00');
}

function buildXmpPacket(p: XmpParams): string {
  const dateStr = isoDate(p.now);
  return (
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +

    // Block 1 — PDF/A identification: part=3, conformance=B
    '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
    '<pdfaid:part>3</pdfaid:part>' +
    '<pdfaid:conformance>B</pdfaid:conformance>' +
    '</rdf:Description>' +

    // Block 2 — Dublin Core
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    '<dc:format>application/pdf</dc:format>' +
    '</rdf:Description>' +

    // Block 3 — PDF properties
    '<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">' +
    `<pdf:Producer>${p.producer}</pdf:Producer>` +
    '</rdf:Description>' +

    // Block 4 — XMP basic
    '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">' +
    `<xmp:CreatorTool>${p.creator}</xmp:CreatorTool>` +
    `<xmp:CreateDate>${dateStr}</xmp:CreateDate>` +
    `<xmp:ModifyDate>${dateStr}</xmp:ModifyDate>` +
    `<xmp:MetadataDate>${dateStr}</xmp:MetadataDate>` +
    '</rdf:Description>' +

    // Block 5 — Factur-X PDF/A extension schema declaration
    '<rdf:Description rdf:about=""' +
    ' xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"' +
    ' xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"' +
    ' xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">' +
    '<pdfaExtension:schemas>' +
    '<rdf:Bag>' +
    '<rdf:li rdf:parseType="Resource">' +
    '<pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>' +
    '<pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>' +
    '<pdfaSchema:prefix>fx</pdfaSchema:prefix>' +
    '<pdfaSchema:property>' +
    '<rdf:Seq>' +
    '<rdf:li rdf:parseType="Resource">' +
    '<pdfaProperty:name>DocumentFileName</pdfaProperty:name>' +
    '<pdfaProperty:valueType>Text</pdfaProperty:valueType>' +
    '<pdfaProperty:category>external</pdfaProperty:category>' +
    '<pdfaProperty:description>The name of the embedded XML invoice file</pdfaProperty:description>' +
    '</rdf:li>' +
    '<rdf:li rdf:parseType="Resource">' +
    '<pdfaProperty:name>DocumentType</pdfaProperty:name>' +
    '<pdfaProperty:valueType>Text</pdfaProperty:valueType>' +
    '<pdfaProperty:category>external</pdfaProperty:category>' +
    '<pdfaProperty:description>The type of the hybrid document in capital letters</pdfaProperty:description>' +
    '</rdf:li>' +
    '<rdf:li rdf:parseType="Resource">' +
    '<pdfaProperty:name>Version</pdfaProperty:name>' +
    '<pdfaProperty:valueType>Text</pdfaProperty:valueType>' +
    '<pdfaProperty:category>external</pdfaProperty:category>' +
    '<pdfaProperty:description>The actual version of the ZUGFeRD data</pdfaProperty:description>' +
    '</rdf:li>' +
    '<rdf:li rdf:parseType="Resource">' +
    '<pdfaProperty:name>ConformanceLevel</pdfaProperty:name>' +
    '<pdfaProperty:valueType>Text</pdfaProperty:valueType>' +
    '<pdfaProperty:category>external</pdfaProperty:category>' +
    '<pdfaProperty:description>The conformance level of the ZUGFeRD data</pdfaProperty:description>' +
    '</rdf:li>' +
    '</rdf:Seq>' +
    '</pdfaSchema:property>' +
    '</rdf:li>' +
    '</rdf:Bag>' +
    '</pdfaExtension:schemas>' +
    '</rdf:Description>' +

    // Block 6 — fx properties
    '<rdf:Description rdf:about=""' +
    ' xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">' +
    `<fx:DocumentType>${p.documentType}</fx:DocumentType>` +
    `<fx:DocumentFileName>${p.filename}</fx:DocumentFileName>` +
    '<fx:Version>1.0</fx:Version>' +
    `<fx:ConformanceLevel>${p.fxConformance}</fx:ConformanceLevel>` +
    '</rdf:Description>' +

    '</rdf:RDF>' +
    '</x:xmpmeta>' +
    '<?xpacket end="w"?>'
  );
}
