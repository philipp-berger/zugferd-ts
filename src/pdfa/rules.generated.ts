/**
 * AUTO-GENERATED — do not edit manually.
 * Regenerate: npm run build:rules
 *
 * Rule data compiled from veraPDF validation profiles
 * (https://github.com/veraPDF/veraPDF-validation-profiles).
 * Copyright the veraPDF Consortium, licensed under CC-BY-4.0
 * (https://creativecommons.org/licenses/by/4.0/).
 *
 * Transformation applied: veraPDF XML profile format -> TypeScript rule descriptors.
 * Subset selected: ZUGFeRD PDF/A-3b relevant rules (~22 rules of 146 total).
 * Selection criteria: rules checkable via the pdf-lib object model without
 *   font-program / colour-space / content-stream parsing; container +
 *   embedded-file focused.
 */

export interface RuleDescriptor {
  /** Rule id, e.g. "ISO_19005_3:6.8:3". */
  id: string;
  /** "ISO_19005_1" | "ISO_19005_3". */
  specification: string;
  /** ISO 19005 clause, e.g. "6.8". */
  clause: string;
  /** Rule ordinal within the clause. */
  testNumber: number;
  /** veraPDF feature-model object type the rule applies to. */
  objectType: string;
  description: string;
  /** Verbatim veraPDF test expression — evaluated at runtime by the mini-evaluator. */
  test: string;
  /** Error message template (%1, %2 argument slots). */
  errorMessage: string;
  /** Property names whose values fill the message slots. */
  errorArguments: string[];
}

export const RULES: RuleDescriptor[] = [
  {
    id: "ISO_19005_1:6.1.3:1",
    specification: "ISO_19005_1",
    clause: "6.1.3",
    testNumber: 1,
    objectType: "CosDocument",
    description: "The file trailer dictionary shall contain the ID keyword.",
    test: "(isLinearized==true)?(firstPageID!=null):(lastID!=null)",
    errorMessage: "The file trailer dictionary does not contain an ID keyword.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.1.3:2",
    specification: "ISO_19005_1",
    clause: "6.1.3",
    testNumber: 2,
    objectType: "CosTrailer",
    description: "The file trailer dictionary shall not contain the Encrypt keyword.",
    test: "isEncrypted != true",
    errorMessage: "The file trailer dictionary contains the Encrypt keyword.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.6.1:1",
    specification: "ISO_19005_1",
    clause: "6.6.1",
    testNumber: 1,
    objectType: "PDAction",
    description: "The document shall not contain any Action types other than GoTo, GoToR, Thread, URI, Named, SubmitForm, Hide, NamedActions, SetOCGState, Rendition, Trans or GoTo3DView.",
    test: "S == \"GoTo\" || S == \"GoToR\" || S == \"Thread\" || S == \"URI\" || S == \"Named\" || S == \"SubmitForm\" || S == \"Hide\" || S == \"SetOCGState\" || S == \"Rendition\" || S == \"Trans\" || S == \"GoTo3DView\"",
    errorMessage: "A forbidden action type %1 is present in the document.",
    errorArguments: ["S"],
  },
  {
    id: "ISO_19005_1:6.6.1:2",
    specification: "ISO_19005_1",
    clause: "6.6.1",
    testNumber: 2,
    objectType: "PDNamedAction",
    description: "Named actions shall be restricted to NextPage, PrevPage, FirstPage and LastPage.",
    test: "N == \"NextPage\" || N == \"PrevPage\" || N == \"FirstPage\" || N == \"LastPage\"",
    errorMessage: "A forbidden named action %1 is present in the document.",
    errorArguments: ["N"],
  },
  {
    id: "ISO_19005_1:6.6.2:3",
    specification: "ISO_19005_1",
    clause: "6.6.2",
    testNumber: 3,
    objectType: "PDDocument",
    description: "The document catalog dictionary shall not include an AA entry.",
    test: "containsAA == false",
    errorMessage: "The document catalog dictionary includes an AA entry.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.2:1",
    specification: "ISO_19005_1",
    clause: "6.7.2",
    testNumber: 1,
    objectType: "PDDocument",
    description: "The document catalog dictionary shall contain a Metadata key whose value is a metadata stream.",
    test: "containsMetadata == true",
    errorMessage: "The document catalog dictionary does not contain a Metadata key.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.2:2",
    specification: "ISO_19005_1",
    clause: "6.7.2",
    testNumber: 2,
    objectType: "PDMetadata",
    description: "The document catalog metadata stream shall not contain a Filter key.",
    test: "isCatalogMetadata==false || Filter==null",
    errorMessage: "The document catalog metadata stream contains a Filter key.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.5:1",
    specification: "ISO_19005_1",
    clause: "6.7.5",
    testNumber: 1,
    objectType: "XMPPackage",
    description: "The bytes attribute shall not be used in the header of an XMP packet.",
    test: "bytes == null",
    errorMessage: "The bytes attribute is used in the header of an XMP packet.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.5:2",
    specification: "ISO_19005_1",
    clause: "6.7.5",
    testNumber: 2,
    objectType: "XMPPackage",
    description: "The encoding attribute shall not be used in the header of an XMP packet.",
    test: "encoding == null",
    errorMessage: "The encoding attribute is used in the header of an XMP packet.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.11:1",
    specification: "ISO_19005_1",
    clause: "6.7.11",
    testNumber: 1,
    objectType: "MainXMPPackage",
    description: "The document metadata stream shall contain a PDF/A identification schema.",
    test: "containsPDFAIdentification == true",
    errorMessage: "The document metadata stream does not contain a PDF/A identification schema.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.11:4",
    specification: "ISO_19005_1",
    clause: "6.7.11",
    testNumber: 4,
    objectType: "MainXMPPackage",
    description: "The pdfaid:part property shall be declared with a valid namespace prefix.",
    test: "partPrefix != null",
    errorMessage: "The pdfaid:part property is not declared with a valid namespace prefix.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.11:5",
    specification: "ISO_19005_1",
    clause: "6.7.11",
    testNumber: 5,
    objectType: "MainXMPPackage",
    description: "The pdfaid:conformance property shall be declared with a valid namespace prefix.",
    test: "conformancePrefix != null",
    errorMessage: "The pdfaid:conformance property is not declared with a valid namespace prefix.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.11:6",
    specification: "ISO_19005_1",
    clause: "6.7.11",
    testNumber: 6,
    objectType: "MainXMPPackage",
    description: "The pdfaid amendment property shall be declared with a valid namespace prefix when present.",
    test: "amdPrefix != null",
    errorMessage: "The pdfaid amendment property is not declared with a valid namespace prefix.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.7.8:1",
    specification: "ISO_19005_1",
    clause: "6.7.8",
    testNumber: 1,
    objectType: "ExtensionSchemaObject",
    description: "The PDF/A extension schema shall not contain undefined fields.",
    test: "containsUndefinedFields == false",
    errorMessage: "The PDF/A extension schema contains undefined fields.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.2.2:1",
    specification: "ISO_19005_1",
    clause: "6.2.2",
    testNumber: 1,
    objectType: "ICCOutputProfile",
    description: "The destination output ICC profile of the PDF/A OutputIntent shall be a valid printer or monitor profile.",
    test: "(deviceClass==\"prtr\"||deviceClass==\"mntr\") && version != null",
    errorMessage: "The PDF/A OutputIntent destination output ICC profile is not a valid printer or monitor profile.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_1:6.3.4:1",
    specification: "ISO_19005_1",
    clause: "6.3.4",
    testNumber: 1,
    objectType: "PDFont",
    description: "For every font used in the document the font program shall be embedded.",
    test: "Subtype == \"Type3\" || Subtype == \"Type0\" || renderingMode == 3 || containsFontFile == true",
    errorMessage: "The font program is not embedded for font %1.",
    errorArguments: ["Subtype"],
  },
  {
    id: "ISO_19005_3:6.6.4:2",
    specification: "ISO_19005_3",
    clause: "6.6.4",
    testNumber: 2,
    objectType: "PDFAIdentification",
    description: "The value of pdfaid:part shall be 3.",
    test: "part == 3",
    errorMessage: "The value of pdfaid:part is %1, but shall be 3.",
    errorArguments: ["part"],
  },
  {
    id: "ISO_19005_3:6.6.4:3",
    specification: "ISO_19005_3",
    clause: "6.6.4",
    testNumber: 3,
    objectType: "PDFAIdentification",
    description: "The value of pdfaid:conformance shall be A, B or U.",
    test: "conformance == \"B\" || conformance == \"U\" || conformance == \"A\"",
    errorMessage: "The value of pdfaid:conformance is %1, but shall be A, B or U.",
    errorArguments: ["conformance"],
  },
  {
    id: "ISO_19005_3:6.8:1",
    specification: "ISO_19005_3",
    clause: "6.8",
    testNumber: 1,
    objectType: "EmbeddedFile",
    description: "The embedded file stream dictionary shall contain a Subtype key whose value is a valid MIME media type.",
    test: "Subtype != null && /^[-\\w+.]+\\/[-\\w+.]+$/.test(Subtype)",
    errorMessage: "The embedded file stream dictionary does not contain a valid Subtype (MIME type): %1.",
    errorArguments: ["Subtype"],
  },
  {
    id: "ISO_19005_3:6.8:3",
    specification: "ISO_19005_3",
    clause: "6.8",
    testNumber: 3,
    objectType: "CosFileSpecification",
    description: "The file specification dictionary for an embedded file shall contain the AFRelationship key.",
    test: "AFRelationship != null",
    errorMessage: "The file specification dictionary for an embedded file does not contain the AFRelationship key.",
    errorArguments: [],
  },
  {
    id: "ISO_19005_3:6.8:4",
    specification: "ISO_19005_3",
    clause: "6.8",
    testNumber: 4,
    objectType: "CosFileSpecification",
    description: "The file specification dictionary for an embedded file shall be referenced from an AF array (be an associated file).",
    test: "isAssociatedFile == true",
    errorMessage: "The file specification dictionary for an embedded file is not referenced from an AF array.",
    errorArguments: [],
  },
];
