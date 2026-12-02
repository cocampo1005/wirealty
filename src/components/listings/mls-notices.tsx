import { business } from '@/content/business'
import { copyrightStatement, mlsCompliance } from '@/content/mls-compliance'
import type { Property } from '@/lib/properties/types'
import { showSampleContent } from '@/lib/site-mode'
import { toTelHref } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'

/**
 * MLS display notices (IDX). Wording lives in content/mls-compliance.ts.
 * Rendered only for listings that come from the MLS feed.
 */

const ET = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  dateStyle: 'medium',
  timeStyle: 'short',
})

export function formatMlsTime(iso: string | undefined): string | undefined {
  if (!iso) return undefined
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? undefined : `${ET.format(date)} ET`
}

/** Phone or email chosen by the listing broker, linked when its form is clear. */
function ContactLink({ value }: { value: string }) {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return (
      <a href={`mailto:${value}`} className="underline underline-offset-4">
        {value}
      </a>
    )
  }
  if (/^[\d\s().+-]{7,}$/.test(value)) {
    return (
      <a href={toTelHref(value)} className="whitespace-nowrap underline underline-offset-4">
        {value}
      </a>
    )
  }
  return <>{value}</>
}

/**
 * Short listing-firm credit for cards and list rows (links to the full
 * disclosure on the detail page). Same size as the card's address line, so it
 * is never smaller than the listing data around it (Schedule A §9, §30.6.12).
 */
export function ListingCourtesy({ property, className }: { property: Property; className?: string }) {
  const office = property.source === 'mls' ? property.attribution?.listingOffice : undefined
  if (!office) return null
  return (
    <p className={cn('text-sm leading-snug text-slate', className)}>
      {mlsCompliance.courtesyPrefix} {office}
    </p>
  )
}

/**
 * Listing firm, agent and contact details, shown prominently on the detail
 * page in the listing data's own type size (Schedule A §9, MLS Rules §30.6.12):
 * the firm's phone, plus the attribution contact the listing broker selected.
 */
export function ListingFirmCredit({ property, className }: { property: Property; className?: string }) {
  const a = property.attribution
  if (property.source !== 'mls' || !a?.listingOffice) return null
  const contacts = [a.listingOfficePhone, a.selectedContact].filter(
    (value, index, all): value is string => Boolean(value) && all.indexOf(value) === index,
  )
  return (
    <p data-mls-protected className={cn('text-base text-ink', className)}>
      {mlsCompliance.courtesyPrefix} <span className="font-semibold">{a.listingOffice}</span>
      {a.listingAgent ? <>, {a.listingAgent}</> : null}
      {contacts.map((value) => (
        <span key={value}>
          {' · '}
          <ContactLink value={value} />
        </span>
      ))}
    </p>
  )
}

/** MLS number, update time and legal notices for a listing detail page. */
export function ListingDetailNotice({ property }: { property: Property }) {
  const a = property.attribution
  if (property.source !== 'mls' || !a) return null
  const updated = formatMlsTime(a.lastUpdated)

  return (
    <section
      data-mls-protected
      aria-label="Listing information and disclaimers"
      className="space-y-3 text-[0.8125rem] leading-relaxed text-slate"
    >
      <ListingFirmCredit property={property} />
      <p>
        {a.mlsName} MLS # {a.mlsNumber}
        {updated ? ` · Listing last updated ${updated}` : ''}
      </p>
      {property.addressHidden ? <p>{mlsCompliance.addressWithheldNotice}</p> : null}
      <MlsLegalText />
    </section>
  )
}

/** Notices for pages that show MLS search results. */
export function SearchResultsNotice({ retrievedAt }: { retrievedAt?: string }) {
  const retrieved = formatMlsTime(retrievedAt)
  return (
    <section
      aria-label="Listing data disclaimers"
      className="mt-16 space-y-3 border-t border-line pt-8 text-[0.8125rem] leading-relaxed text-slate"
    >
      <p className="text-[0.9375rem] font-semibold text-navy-deep">{mlsCompliance.presentedBy}</p>
      {retrieved ? <p>Listing data retrieved {retrieved}.</p> : null}
      <MlsLegalText />
    </section>
  )
}

function MlsLegalText() {
  return (
    <>
      <p>{mlsCompliance.accuracyNotice}</p>
      <p>{copyrightStatement(new Date().getFullYear())}</p>
      <p>
        To report inaccurate listing information, contact{' '}
        <a href={`mailto:${mlsCompliance.correctionsContact}`} className="underline underline-offset-4">
          {mlsCompliance.correctionsContact}
        </a>
        .
      </p>
      {showSampleContent && !mlsCompliance.confirmed ? (
        <p className="border border-dashed border-brand-red/50 px-3 py-2 text-ink">
          <strong className="mr-2 text-[0.6875rem] tracking-[0.16em] text-brand-red uppercase">Preview only</strong>
          MLS notice wording is pending confirmation with MIAMI REALTORS® ({business.name} data license, Schedules A
          and C).
        </p>
      ) : null}
    </>
  )
}
