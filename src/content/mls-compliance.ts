import { business } from './business'

/**
 * MLS display notices for IDX listings (MIAMI REALTORS® / SEFMLS via Bridge).
 *
 * Sources:
 * - MIAMI REALTORS® Data License Agreement (updated May 14, 2024), Schedules A
 *   and C, as supplied by the brokerage — not yet compared with the executed
 *   Bridge copy.
 * - MIAMI MLS Rules and Regulations, Section 30 (last updated August 21, 2025):
 *   https://www.miamirealtors.com/wp-content/uploads/bsk-pdf-manager/2019/12/MLS-RR-and-Fines.pdf
 *
 * [CONFIRM] Keep `confirmed: false` until the wording below has been checked
 * against the executed agreement and the current MLS rules — in particular the
 * copyright statement, where Schedules A and C differ (see below).
 * See CONTENT_VERIFICATION.md §6a.
 */

/**
 * Schedule A §10 and Schedule C §3 each require a copyright statement and
 * disclaimer on every website, but word them differently. Both are kept
 * verbatim; MIAMI must confirm which one (or whether either) is acceptable.
 * Neither is treated as definitive.
 */
export const copyrightStatements = {
  /** Schedule A §10 (the schedule also permits "Copyright SEFMLS © YYYY" as the first sentence). */
  scheduleA: (year: number) =>
    `Copyright Southeast Florida Multiple Listing Service © ${year}. Accuracy of listing information is not guaranteed. Listing information is provided for personal consumer, non-commercial use, solely to identify potential properties for potential purchase. All other use is strictly prohibited, is a violation of the terms of use, and may violate federal and state law.`,
  /** Schedule C §3. */
  scheduleC: (year: number) =>
    `Copyright Southeast Florida MLS a/k/a SEFMLS © ${year}. Accuracy of listing information is not guaranteed. Listing information is provided for personal consumer, non-commercial use, solely to identify potential properties for potential purchase. All other use is strictly prohibited and may be a violation of federal and state law.`,
} as const

export type CopyrightVariant = keyof typeof copyrightStatements

export const mlsCompliance = {
  confirmed: false,

  /** How the MLS is named next to the MLS number. */
  mlsName: 'SEFMLS',

  /** Schedule A §9 — exact required statement for other firms' listings. */
  courtesyPrefix: 'This listing is courtesy of',

  /** MLS Rules §30.7.5 — MIAMI "may require" the listing agent's identity; shown to be safe. */
  showListingAgent: true,

  /** Schedule C §2 — accuracy notice on all displayed Licensed Content. */
  accuracyNotice: 'Listing information is deemed reliable but is not guaranteed accurate by MIAMI REALTORS®.',

  /**
   * Interim choice of copyright statement, pending MIAMI's confirmation.
   * Schedule C's text is used because Schedule C §3 states it "must" be added
   * to all websites; this is not a determination that it is the correct one.
   */
  copyrightVariant: 'scheduleC' as CopyrightVariant,

  /** MLS Rules §30.6.3 / Schedule A §3 — shown where an owner has withheld the address. */
  addressWithheldNotice: 'Address withheld at the owner’s request.',

  /** MLS Rules §30.6.9 — consumers must be able to report inaccurate data. */
  correctionsContact: business.email,

  /** MLS Rules §30.5.3 / §30.6.7 — the display must be identified as the brokerage's own. */
  presentedBy: `Presented by ${business.name}, ${business.licensing.statement.replace(' · ', ', ')}.`,
} as const

// Refresh: Schedule A §5 allows up to 24 hours; MLS Rules §30.6.5 require at
// least every 12 hours. Listing data is re-queried from Bridge after at most
// 10 minutes (lib/mls/mls-repository.ts, lib/mls/listing-exists.ts).

export function copyrightStatement(year: number): string {
  return copyrightStatements[mlsCompliance.copyrightVariant](year)
}
