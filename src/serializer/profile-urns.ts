/**
 * GuidelineID URNs for each ZUGFeRD/Factur-X profile.
 *
 * Extracted to a separate module to avoid circular imports between cii.ts
 * (main serializer) and cii-sections.ts (builder helpers).
 */
import { ZugferdProfile } from '../model/invoice.js';

/** Maps each ZugferdProfile to its canonical GuidelineID URN. */
export const PROFILE_URNS: Record<ZugferdProfile, string> = {
  [ZugferdProfile.MINIMUM]: 'urn:factur-x.eu:1p0:minimum',
  [ZugferdProfile.BASICWL]: 'urn:factur-x.eu:1p0:basicwl',
  [ZugferdProfile.BASIC]: 'urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic',
  [ZugferdProfile.EN16931]: 'urn:cen.eu:en16931:2017',
  [ZugferdProfile.EXTENDED]: 'urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended',
  /**
   * XRechnung 3.0 CIUS CII — KoSIT official URN.
   * Older documents list the `xoev-de:...xrechnung_2.x` form; this
   * library targets 3.0 (domain changed to xeinkauf.de, current KoSIT release).
   */
  [ZugferdProfile.XRECHNUNG]:
    'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
};

// ---------------------------------------------------------------------------
// XRechnung 3.0 identifiers + UBL 2.1 namespaces.
// All values verified against the KoSIT XRechnung test suite (itplr-kosit).
// ---------------------------------------------------------------------------

/** XRechnung 3.0 CIUS customization id (UBL `cbc:CustomizationID` / CII GuidelineID). */
export const UBL_CUSTOMIZATION_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';

/** XRechnung business-process profile id (UBL `cbc:ProfileID` / CII BusinessProcess). */
export const UBL_PROFILE_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

/** UBL 2.1 Invoice root namespace. */
export const NS_UBL_INVOICE =
  'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
/** UBL 2.1 CreditNote root namespace. */
export const NS_UBL_CREDITNOTE =
  'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2';
/** UBL 2.1 Common Aggregate Components (cac:) namespace. */
export const NS_CAC =
  'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
/** UBL 2.1 Common Basic Components (cbc:) namespace. */
export const NS_CBC =
  'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';

/**
 * Reverse lookup: resolve a GuidelineID URN to its {@link ZugferdProfile}.
 * Used by the CII parser for profile auto-detection (PARSE-03).
 * Throws on an unknown / unmapped URN — round-trip fidelity requires the exact profile.
 */
export function reverseProfileUrn(urn: string): ZugferdProfile {
  const entries = Object.entries(PROFILE_URNS) as [ZugferdProfile, string][];
  for (const [profile, profileUrn] of entries) {
    if (profileUrn === urn) return profile;
  }
  throw new Error(`Unknown CII profile URN: "${urn}"`);
}
