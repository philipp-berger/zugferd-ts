/**
 * Postal address (BG-5 seller, BG-8 buyer).
 */
export interface PostalAddress {
  /** BT-35 / BT-50 Street address line 1 */
  street: string;
  /** BT-36 / BT-51 Additional street line */
  additionalStreet?: string;
  /** BT-37 / BT-52 City */
  city: string;
  /** BT-38 / BT-53 Postal code */
  zip: string;
  /** BT-40 / BT-55 Country code — ISO 3166-1 alpha-2 (e.g. "DE") */
  countryCode: string;
  /** BT-39 / BT-54 Country subdivision (state/region) */
  countrySubdivision?: string;
}

/**
 * Contact person details (BG-6 seller contact, BG-9 buyer contact).
 */
export interface Contact {
  /** BT-41 / BT-56 Contact name */
  name?: string;
  /** BT-42 / BT-57 Phone */
  phone?: string;
  /** BT-43 / BT-58 Email */
  email?: string;
}

/**
 * Bank / payment account details for the payee.
 * Used in PaymentMeans and optionally attached to the seller party.
 */
export interface BankDetails {
  /** IBAN of the payee account */
  iban: string;
  /** BIC / SWIFT code */
  bic?: string;
  /** Account holder name */
  accountName?: string;
}

/**
 * Trade party — seller (BG-4) or buyer (BG-7).
 */
export interface TradeParty {
  /** BT-27 / BT-44 Party name */
  name: string;
  /** BG-5 / BG-8 Postal address */
  address: PostalAddress;
  /** BT-31 / BT-48 VAT identification number */
  vatId?: string;
  /** BT-30 / BT-47 Legal registration identifier */
  legalRegistrationId?: string;
  /** Scheme for legalRegistrationId (e.g. "0002" for SIRENE, "0088" for EAN) */
  legalRegistrationScheme?: string;
  /** BG-6 / BG-9 Contact */
  contact?: Contact;
  /**
   * BT-34 / BT-35 Electronic address (endpoint). `scheme` is the EAS code
   * (Electronic Address Scheme, e.g. 'EM' for email — the default).
   */
  electronicAddress?: { value: string; scheme?: string };
  /** Payee bank details (seller only — used in PaymentMeans) */
  bankDetails?: BankDetails;
}
