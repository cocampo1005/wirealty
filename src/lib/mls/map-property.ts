import { mlsCompliance } from '@/content/mls-compliance'
import { cities } from '@/content/communities'
import { propertyTypeLabels } from '@/lib/properties/labels'
import { slugify } from '@/lib/properties/search'
import type {
  ListingIntent,
  Property,
  PropertyAvailability,
  PropertyImage,
  PropertyPrice,
} from '@/lib/properties/types'
import { DISPLAYABLE_STATUSES } from './query'
import { buildListingSlug, isListingKey } from './slug'
import { findTypeRule } from './type-map'

/**
 * Maps a MIAMI (RESO) Property record from Bridge to the site's Property model.
 *
 * Returns null for anything that must not be displayed. Listing content is
 * passed through unmodified (no rewriting of remarks or photos); fields that
 * would require guessing — such as the unit of a commercial lease rate — are
 * left out rather than inferred.
 */

export type ResoRecord = Record<string, unknown>

/** Photo hosts used by the MIAMI feed (verified December 2026). */
export const MLS_MEDIA_HOSTS = ['dvvjkgh94f2v6.cloudfront.net', 'cdn.rets.ly'] as const

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const pos = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

const nonNeg = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

/** IDX display flags, re-checked on every record (the query applies them too). */
export function isDisplayable(record: ResoRecord): boolean {
  return (
    record.IDXParticipationYN === true &&
    record.InternetEntireListingDisplayYN !== false &&
    record.MIAMIRE_MLSOnlyYN !== true &&
    record.MIAMIRE_IsDeleted !== true &&
    (DISPLAYABLE_STATUSES as readonly unknown[]).includes(record.StandardStatus)
  )
}

/** Only an explicit `true` permits showing the address. */
export function isAddressDisplayAllowed(record: ResoRecord): boolean {
  return record.InternetAddressDisplayYN === true
}

function streetLine(record: ResoRecord): string | undefined {
  const parts = [record.StreetNumber, record.StreetDirPrefix, record.StreetName, record.StreetSuffix, record.StreetDirSuffix]
    .map(str)
    .filter(Boolean)
  if (parts.length >= 2) return parts.join(' ')
  // UnparsedAddress usually contains the full line ("123 Main St, City FL 33000"): keep the street part.
  return str(record.UnparsedAddress)?.split(',')[0]?.trim() || undefined
}

/**
 * Sale and lease are asserted only where MIAMI says so. "Commercial Sale" is a
 * record class, not a statement that the property is for sale: most records
 * in it carry no flag, and many of those hold lease-sized figures. Unflagged
 * records are left unspecified rather than assumed to be sales.
 */
function availabilityOf(record: ResoRecord, intent: 'sale' | 'lease' | 'flagged'): PropertyAvailability {
  if (intent !== 'flagged') return { sale: intent === 'sale', lease: intent === 'lease' }
  return { sale: record.MIAMIRE_ForSaleYN === true, lease: record.MIAMIRE_ForLeaseYN === true }
}

const LEASE_PERIODS: Record<string, PropertyPrice['period']> = {
  Weekly: 'week',
  Monthly: 'month',
  Annually: 'year',
}

interface PriceResult {
  price?: PropertyPrice
  priceNote?: string
}

/**
 * Prices are shown only when MIAMI's data says what they are; units are never
 * inferred from the size of a figure.
 *
 * Commercial ("flagged") records:
 *   - for sale only (MIAMIRE_ForSaleYN)                 → the listed sale price
 *   - for sale and lease, and this record is the sale
 *     listing (its own MLS number is MIAMIRE_ForSaleMLSNumber) → the sale price, labeled as such
 *   - for lease only                                    → "Contact for lease rate"
 *   - for sale and lease otherwise, or unflagged        → "Contact for pricing"
 * The lease figure's unit (monthly, annual, per sq ft) is not in the feed, so
 * it is never displayed, and hidden figures are not kept on the record.
 */
function priceOf(record: ResoRecord, intent: 'sale' | 'lease' | 'flagged', availability: PropertyAvailability): PriceResult {
  const amount = pos(record.ListPrice)

  if (intent === 'flagged') {
    if (availability.sale && !availability.lease) return amount ? { price: { amount } } : {}
    if (availability.sale && availability.lease) {
      const isSaleRecord = str(record.ListingId) !== undefined && str(record.ListingId) === str(record.MIAMIRE_ForSaleMLSNumber)
      return isSaleRecord && amount ? { price: { amount, qualifier: 'sale' } } : { priceNote: 'Contact for pricing' }
    }
    return { priceNote: availability.lease ? 'Contact for lease rate' : 'Contact for pricing' }
  }

  if (!amount) return {}

  if (availability.lease) {
    // Residential rent: the period is shown only when the listing states it.
    const period = typeof record.LeaseAmountFrequency === 'string' ? LEASE_PERIODS[record.LeaseAmountFrequency] : undefined
    return { price: period ? { amount, period } : { amount } }
  }

  return { price: { amount } }
}

function mediaOf(record: ResoRecord, altBase: string, limit: number): PropertyImage[] {
  if (!Array.isArray(record.Media)) return []
  return (record.Media as ResoRecord[])
    .filter((item) => item && (item.MediaCategory === undefined || item.MediaCategory === 'Photo'))
    .filter((item) => {
      const url = str(item.MediaURL)
      if (!url) return false
      try {
        const parsed = new URL(url)
        return parsed.protocol === 'https:' && (MLS_MEDIA_HOSTS as readonly string[]).includes(parsed.host)
      } catch {
        return false
      }
    })
    .sort((a, b) => (Number(a.Order) || 0) - (Number(b.Order) || 0))
    .slice(0, limit)
    .map((item, index) => ({
      src: str(item.MediaURL)!,
      alt: str(item.ShortDescription) ?? `Photo ${index + 1} of ${altBase}`,
      // The feed does not supply dimensions; images are rendered in fixed-ratio frames.
      width: 1024,
      height: 768,
      remote: true,
    }))
}

const FLORIDA_BOUNDS = { minLat: 24, maxLat: 31.5, minLng: -88, maxLng: -79.5 }

function coordinatesOf(record: ResoRecord): Property['coordinates'] {
  const lat = record.Latitude
  const lng = record.Longitude
  if (typeof lat !== 'number' || typeof lng !== 'number') return undefined
  const inBounds =
    lat >= FLORIDA_BOUNDS.minLat &&
    lat <= FLORIDA_BOUNDS.maxLat &&
    lng >= FLORIDA_BOUNDS.minLng &&
    lng <= FLORIDA_BOUNDS.maxLng
  return inBounds ? { lat, lng } : undefined
}

export interface MapOptions {
  /** Maximum number of photos to keep (lists only need the cover photo). */
  mediaLimit?: number
  /** Include public remarks and zoning (detail pages). */
  detail?: boolean
}

export function mapResoProperty(record: ResoRecord, options: MapOptions = {}): Property | null {
  const key = str(record.ListingKey)
  if (!key || !isListingKey(key)) return null
  if (!isDisplayable(record)) return null

  const rule = findTypeRule(record.PropertyType, record.PropertySubType)
  if (!rule || !rule.type) return null

  const city = str(record.City)
  const state = str(record.StateOrProvince) ?? 'FL'
  if (!city) return null

  const availability = availabilityOf(record, rule.intent)
  // Unspecified commercial records keep 'sale' as the nominal intent (the model requires one); availability says the truth.
  const intent: ListingIntent = availability.lease && !availability.sale ? 'lease' : 'sale'
  const typeLabel = propertyTypeLabels[rule.type]

  const addressAllowed = isAddressDisplayAllowed(record)
  const line1 = addressAllowed ? streetLine(record) : undefined
  // Without a displayable street line the listing is presented by type and city.
  const addressHidden = !line1
  const unit = addressAllowed ? str(record.UnitNumber) : undefined
  const title = addressHidden ? `${typeLabel} in ${city}` : undefined
  const readableName = addressHidden ? `${typeLabel} ${city}` : `${line1} ${city}`

  // A map pin would reveal a withheld address, so coordinates go with it.
  const coordinates = addressHidden ? undefined : coordinatesOf(record)

  const { price, priceNote } = priceOf(record, rule.intent, availability)
  const citySlug = cities.find((item) => slugify(item.name) === slugify(city))?.slug
  const remarks = options.detail ? str(record.PublicRemarks) : undefined

  const property: Property = {
    id: key,
    slug: buildListingSlug(key, readableName),
    source: 'mls',
    category: rule.category,
    propertyType: rule.type,
    intent,
    availability,
    status: 'active',
    title,
    addressHidden: addressHidden || undefined,
    address: {
      line1: line1 ?? '',
      unit,
      city,
      citySlug,
      county: str(record.CountyOrParish),
      state,
      postalCode: str(record.PostalCode) ?? '',
    },
    coordinates,
    price,
    priceNote,
    summary: '',
    description: remarks ? [remarks] : [],
    highlights: [],
    media: mediaOf(record, title ?? `${line1}, ${city}`, options.mediaLimit ?? 100),
    listedAt: str(record.OnMarketDate) ?? str(record.ListingContractDate),
    attribution: {
      mlsName: mlsCompliance.mlsName,
      mlsNumber: str(record.ListingId) ?? key,
      listingOffice: str(record.ListOfficeName),
      listingOfficePhone: str(record.ListOfficePhone),
      selectedContact: str(record.MIAMIRE_AttributionContact)?.slice(0, 120),
      listingAgent: mlsCompliance.showListingAgent ? str(record.ListAgentFullName) : undefined,
      lastUpdated: str(record.ModificationTimestamp),
    },
  }

  const yearBuilt = pos(record.YearBuilt)
  if (rule.category === 'residential') {
    const hoa = record.AssociationFeeFrequency === 'Monthly' ? pos(record.AssociationFee) : undefined
    property.residential = {
      bedrooms: nonNeg(record.BedroomsTotal),
      bathrooms: pos(record.BathroomsTotalDecimal) ?? pos(record.BathroomsTotalInteger),
      livingAreaSqFt: pos(record.LivingArea),
      lotSizeSqFt: pos(record.LotSizeSquareFeet),
      yearBuilt,
      hoaFeeMonthly: hoa,
    }
  } else {
    property.commercial = {
      buildingSizeSqFt: pos(record.BuildingAreaTotal) ?? (rule.resoPropertyType === 'Residential Income' ? pos(record.LivingArea) : undefined),
      lotSizeAcres: pos(record.LotSizeAcres),
      unitCount: pos(record.NumberOfUnitsTotal),
      yearBuilt,
      zoning: options.detail ? str(record.Zoning) : undefined,
    }
  }

  return property
}
