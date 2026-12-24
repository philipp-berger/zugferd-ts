// ZUGFeRD-ts — public API barrel

// Model — invoice
export type { Invoice, InvoiceHeader, CurrencyCode } from './model/invoice.js';
export { ZugferdProfile, InvoiceType } from './model/invoice.js';

// Model — trade parties
export type { TradeParty, PostalAddress, Contact, BankDetails } from './model/party.js';

// Model — line items
export type { Item, Product, LineAllowance, LineCharge } from './model/item.js';

// Model — tax
export type { TaxBreakdown } from './model/tax.js';
export { TaxCategoryCode } from './model/tax.js';

// Model — document-level allowances/charges
export type { Allowance, Charge } from './model/allowance.js';

// Model — payment
export type { PaymentMeans, PaymentTerms } from './model/payment.js';
export type { PaymentMeansTypeCode } from './model/payment.js';

// Serializer
export { serializeToXml, PROFILE_URNS } from './serializer/cii.js';

// Parser — CII XML → typed Invoice (with profile auto-detection)
export { parseCiiXml, detectProfile } from './parser/cii.js';

// XRechnung — UBL 2.1 serialize/parse, dedicated CII variant, UBL XSD validation
export { serializeToUbl } from './serializer/ubl.js';
export { serializeCiiXrechnung } from './serializer/cii-xrechnung.js';
export { parseUblXml } from './parser/ubl.js';
export { validateUblXml } from './validator/ubl-xsd.js';
export type { UblValidationResult, UblValidationError } from './validator/ubl-xsd.js';

// XML validation — CII XSD (all profiles) + EN16931 Schematron, structured report
export {
  validateXml,
  validateCiiXsd,
  validateEn16931Schematron,
  summarize,
} from './validator/index.js';
export type {
  ValidateXmlOptions,
  ValidationResult,
  ValidationIssue,
  ValidationSeverity,
  ValidationSource,
} from './validator/index.js';

// Utils
export { toDecimalString, roundHalfUp, computeTotals } from './utils/money.js';
export type { Totals, LineInput } from './utils/money.js';

// PDF — embed / extract
export { embedXml } from './pdf/embedder.js';
export type { EmbedOptions } from './pdf/embedder.js';
export { extractXml } from './pdf/extract.js';

// PDF/A-3b structural validation (verapdf-lite — pure-JS veraPDF ZUGFeRD subset)
export { validatePdfA, RULES as PDFA_RULES } from './pdfa/index.js';
export type {
  PdfaValidationResult,
  PdfaIssue,
  PdfaSeverity,
  RuleDescriptor as PdfaRuleDescriptor,
} from './pdfa/index.js';

// Unified receiver — accepts a ZUGFeRD PDF or a standalone XRechnung XML
export { receiveInvoice, parseInvoiceXml, detectXmlSyntax } from './receiver.js';
export type { ReceiverInput, EinvoiceSyntax } from './receiver.js';

// Adapter — e-invoices from a flat request payload
export * as einvoice from './adapter/einvoice.js';
export type {
  EinvoiceSellerBuyer,
  EinvoiceLine,
  EinvoiceGenerateRequest,
  EinvoiceGenerateResponse,
  EinvoiceEmbedResponse,
} from './adapter/einvoice.js';
export { generateEinvoice, embedCiiXmlIntoPdf } from './adapter/einvoice.js';
