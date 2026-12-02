import { cities, counties } from '@/content/communities'
import type { PropertyCategory, PropertySearchFilters, PropertyType } from '@/lib/properties/types'
import { enabledTypeRules, filterTypeAliases, type MlsTypeRule } from './type-map'

/**
 * Builds Bridge (OData v4) queries from the site's search filters.
 *
 * Every query is assembled from fixed field names and validated values —
 * user input only ever appears as escaped string literals or finite numbers.
 */

/** Bridge limits ($top ≤ 200, $skip ≤ 10,000), verified December 2026. */
export const BRIDGE_MAX_TOP = 200
export const BRIDGE_MAX_SKIP = 10_000

/** Statuses the approved standard IDX feed may display. Active only until MIAMI confirms more. */
export const DISPLAYABLE_STATUSES = ['Active'] as const

/** Fields requested for result lists. Restricted fields (showing instructions, agent contact, compensation, seller data) are never requested. */
export const SEARCH_FIELDS = [
  'ListingKey',
  'ListingId',
  'StandardStatus',
  'PropertyType',
  'PropertySubType',
  'ListPrice',
  'LeaseAmountFrequency',
  'MIAMIRE_ForSaleYN',
  'MIAMIRE_ForLeaseYN',
  'MIAMIRE_ForSaleMLSNumber',
  'StreetNumber',
  'StreetDirPrefix',
  'StreetName',
  'StreetSuffix',
  'StreetDirSuffix',
  'UnitNumber',
  'UnparsedAddress',
  'City',
  'CountyOrParish',
  'StateOrProvince',
  'PostalCode',
  'Latitude',
  'Longitude',
  'BedroomsTotal',
  'BathroomsTotalDecimal',
  'BathroomsTotalInteger',
  'LivingArea',
  'BuildingAreaTotal',
  'LotSizeSquareFeet',
  'LotSizeAcres',
  'YearBuilt',
  'NumberOfUnitsTotal',
  'AssociationFee',
  'AssociationFeeFrequency',
  'ListOfficeName',
  'ListOfficePhone',
  'ListAgentFullName',
  'MIAMIRE_AttributionContact',
  'OnMarketDate',
  'ListingContractDate',
  'ModificationTimestamp',
  'IDXParticipationYN',
  'InternetEntireListingDisplayYN',
  'InternetAddressDisplayYN',
  'MIAMIRE_MLSOnlyYN',
  'MIAMIRE_IsDeleted',
  'Media',
] as const

/** Detail pages additionally show the public remarks and zoning. */
export const DETAIL_FIELDS = [...SEARCH_FIELDS, 'PublicRemarks', 'Zoning'] as const

/** OData string literal with single quotes doubled. */
export function odataString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

const list = (values: readonly string[]) => values.map(odataString).join(',')
const and = (...parts: (string | false | undefined)[]) =>
  parts.filter(Boolean).map((part) => `(${part})`).join(' and ')
const or = (...parts: string[]) => parts.map((part) => `(${part})`).join(' or ')

/**
 * Defensive IDX guard, applied to every query even though the approved feed is
 * already filtered: participating, displayable, not MLS-only, not deleted, and
 * in a displayable status. The mapper re-checks the same flags on each record.
 */
export function idxGuardFilter(): string {
  return and(
    'IDXParticipationYN eq true',
    'InternetEntireListingDisplayYN ne false',
    'MIAMIRE_MLSOnlyYN ne true',
    'MIAMIRE_IsDeleted ne true',
    `StandardStatus in (${list(DISPLAYABLE_STATUSES)})`,
  )
}

function ruleFilter(rule: MlsTypeRule): string {
  return `PropertyType eq ${odataString(rule.resoPropertyType)} and PropertySubType in (${list(rule.resoSubTypes)})`
}

/**
 * Commercial sale and lease searches use MIAMI's explicit flags only.
 * Unflagged "Commercial Sale" records appear only in searches without a
 * sale/lease choice (their arrangement is not stated).
 */
const COMMERCIAL_LEASE = "PropertyType eq 'Commercial Sale' and MIAMIRE_ForLeaseYN eq true"
const COMMERCIAL_SALE = "PropertyType eq 'Commercial Sale' and MIAMIRE_ForSaleYN eq true"

/**
 * Listings whose ListPrice is published as a price: everything except
 * commercial records that are not offered for sale only. (Dual listings whose
 * own record is the sale listing do show their sale price, but OData cannot
 * compare two fields, so they are left out of price filters and price sorting.)
 */
const PRICE_PUBLISHED =
  "PropertyType ne 'Commercial Sale' or (MIAMIRE_ForSaleYN eq true and MIAMIRE_ForLeaseYN ne true)"

function intentFilter(rules: MlsTypeRule[], intent: 'sale' | 'lease'): string | null {
  const parts = new Set<string>()
  for (const rule of rules) {
    const type = odataString(rule.resoPropertyType)
    if (rule.intent === 'flagged') parts.add(intent === 'lease' ? COMMERCIAL_LEASE : COMMERCIAL_SALE)
    else if (rule.intent === intent) parts.add(`PropertyType eq ${type}`)
  }
  return parts.size > 0 ? or(...parts) : null
}

function rulesFor(category: PropertyCategory | undefined, types: PropertyType[] | undefined): MlsTypeRule[] {
  const wanted = types?.length ? new Set(types.map((type) => filterTypeAliases[type] ?? type)) : null
  return enabledTypeRules().filter(
    (rule) => (!category || rule.category === category) && (!wanted || (rule.type && wanted.has(rule.type))),
  )
}

/** Location slug → OData clause, or null when the slug is unknown. */
function locationFilter(slug: string): string | null {
  const county = counties.find((item) => item.slug === slug)
  if (county) return `CountyOrParish eq ${odataString(county.name)}`
  const city = cities.find((item) => item.slug === slug)
  if (city) return `City eq ${odataString(city.name)}`
  return null
}

const SEARCH_TERM = /^[\p{L}\p{N}#.'&-]{1,40}$/u

/** Splits free text into safe terms (max 5). */
export function searchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((term) => SEARCH_TERM.test(term))
    .slice(0, 5)
}

function termFilter(term: string): string {
  const value = odataString(term)
  return or(
    `contains(tolower(City),${value})`,
    `PostalCode eq ${value}`,
    `ListingId eq ${odataString(term.toUpperCase())}`,
    // Addresses are only searchable where the owner allows them to be displayed.
    `InternetAddressDisplayYN eq true and contains(tolower(UnparsedAddress),${value})`,
  )
}

const num = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value)

export interface BuiltQuery {
  /** OData $filter, or null when the filters cannot match anything (no request needed). */
  filter: string | null
  orderby: string
}

export function buildSearchQuery(filters: PropertySearchFilters): BuiltQuery {
  const orderby = sortOrder(filters)
  const rules = rulesFor(filters.category, filters.propertyTypes)
  if (rules.length === 0) return { filter: null, orderby }

  const clauses: (string | false | undefined)[] = [idxGuardFilter(), or(...rules.map(ruleFilter))]

  if (filters.intent) {
    const intent = intentFilter(rules, filters.intent)
    if (!intent) return { filter: null, orderby }
    clauses.push(intent)
  }

  if (filters.location) {
    const location = locationFilter(filters.location)
    if (!location) return { filter: null, orderby }
    clauses.push(location)
  }

  if (filters.query) {
    const terms = searchTerms(filters.query)
    if (terms.length === 0) return { filter: null, orderby }
    clauses.push(...terms.map(termFilter))
  }

  const sortsByPrice = filters.sort === 'price-asc' || filters.sort === 'price-desc'
  if (num(filters.minPrice) || num(filters.maxPrice) || sortsByPrice) {
    // Unpublished figures are never matched or ordered by value.
    clauses.push(PRICE_PUBLISHED)
  }
  if (num(filters.minPrice)) clauses.push(`ListPrice ge ${filters.minPrice}`)
  if (num(filters.maxPrice)) clauses.push(`ListPrice le ${filters.maxPrice}`)

  if (filters.category !== 'commercial') {
    if (num(filters.minBedrooms)) clauses.push(`BedroomsTotal ge ${filters.minBedrooms}`)
    if (num(filters.minBathrooms)) clauses.push(`BathroomsTotalDecimal ge ${filters.minBathrooms}`)
  }

  if (num(filters.minSqFt)) {
    const size = filters.minSqFt
    clauses.push(
      filters.category === 'residential'
        ? `LivingArea ge ${size}`
        : filters.category === 'commercial'
          ? `BuildingAreaTotal ge ${size} or LivingArea ge ${size}`
          : `LivingArea ge ${size} or BuildingAreaTotal ge ${size}`,
    )
  }

  if (num(filters.minUnits) && filters.category !== 'residential') {
    clauses.push(`NumberOfUnitsTotal ge ${filters.minUnits}`)
  }

  return { filter: and(...clauses), orderby }
}

function sortOrder(filters: PropertySearchFilters): string {
  switch (filters.sort) {
    case 'price-asc':
      return 'ListPrice asc,ListingKey asc'
    case 'price-desc':
      return 'ListPrice desc,ListingKey asc'
    case 'size-desc':
      return filters.category === 'commercial'
        ? 'BuildingAreaTotal desc,ListingKey asc'
        : 'LivingArea desc,ListingKey asc'
    case 'newest':
    default:
      return 'OnMarketDate desc,ListingKey asc'
  }
}

/** Highest page number Bridge can serve for a page size ($skip ≤ 10,000). */
export function maxReachablePage(pageSize: number): number {
  return Math.floor(BRIDGE_MAX_SKIP / pageSize) + 1
}

/** Single-listing lookup with the same IDX guard. */
export function listingKeyFilter(keys: string[]): string {
  return and(idxGuardFilter(), `ListingKey in (${list(keys)})`)
}
