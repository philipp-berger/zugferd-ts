/**
 * Payment means type codes — UNTDID 4461.
 * Not enumerated exhaustively; common values:
 *   30 = credit transfer
 *   58 = SEPA credit transfer
 *   48 = bank card
 *   49 = direct debit
 */
export type PaymentMeansTypeCode = string;

/**
 * Payment means (BG-16) — describes how the invoice should be paid.
 * Multiple entries allowed; we support a single entry.
 */
export interface PaymentMeans {
  /** BT-81 Payment means type code (UNTDID 4461) */
  typeCode: PaymentMeansTypeCode;
  /** BT-84 Payee IBAN */
  payeeIban?: string;
  /** BT-86 Payee BIC / SWIFT */
  payeeBic?: string;
  /** BT-85 Payee account name */
  payeeAccountName?: string;
  /** BT-83 Remittance information / payment reference */
  paymentReference?: string;
}

/**
 * Payment terms (BT-20 note + BT-9 due date).
 */
export interface PaymentTerms {
  /** BT-20 Free-text payment terms description */
  description?: string;
  /** BT-9 Payment due date */
  dueDate?: Date;
}
