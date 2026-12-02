import { describe, expect, it } from 'vitest'
import {
  BRIDGE_MAX_SKIP,
  DETAIL_FIELDS,
  SEARCH_FIELDS,
  buildSearchQuery,
  idxGuardFilter,
  listingKeyFilter,
  maxReachablePage,
  odataString,
  searchTerms,
} from '@/lib/mls/query'

describe('buildSearchQuery', () => {
  it('always applies the IDX guard and Active-only status', () => {
    const { filter } = buildSearchQuery({})
    expect(filter).toContain(idxGuardFilter())
    expect(filter).toContain("StandardStatus in ('Active')")
    expect(filter).toContain('IDXParticipationYN eq true')
    expect(filter).toContain('InternetEntireListingDisplayYN ne false')
    expect(filter).toContain('MIAMIRE_MLSOnlyYN ne true')
    expect(filter).not.toMatch(/Pending|Closed|Coming Soon/)
  })

  it('restricts to enabled types only', () => {
    const { filter } = buildSearchQuery({})
    expect(filter).toContain("'Single Family Residence'")
    expect(filter).not.toContain('Mobile Home')
    expect(filter).not.toContain('Hotel/Motel')
    expect(filter).not.toContain("'Commercial Land'")
    expect(filter).not.toContain("'Business Opportunity'")
  })

  it('uses the MIAMI lease flag for commercial leases', () => {
    const { filter } = buildSearchQuery({ category: 'commercial', intent: 'lease' })
    expect(filter).toContain("PropertyType eq 'Commercial Sale' and MIAMIRE_ForLeaseYN eq true")
    expect(filter).not.toContain("PropertyType eq 'Residential Lease'")
  })

  it('uses only the explicit sale flag for commercial sale searches', () => {
    const { filter } = buildSearchQuery({ category: 'commercial', intent: 'sale' })
    expect(filter).toContain("PropertyType eq 'Commercial Sale' and MIAMIRE_ForSaleYN eq true")
    expect(filter).not.toContain('MIAMIRE_ForLeaseYN ne true or')
    expect(filter).toContain("PropertyType eq 'Residential Income'")
  })

  it('maps residential rent searches to Residential Lease', () => {
    const { filter } = buildSearchQuery({ category: 'residential', intent: 'lease' })
    expect(filter).toContain("PropertyType eq 'Residential Lease'")
    expect(filter).not.toContain('MIAMIRE_ForLeaseYN eq true')
  })

  it('maps the warehouse filter to MIAMI industrial subtypes', () => {
    const { filter } = buildSearchQuery({ category: 'commercial', propertyTypes: ['warehouse'] })
    expect(filter).toContain("'Industrial','Flex Space'")
    expect(filter).not.toContain("'Office'")
  })

  it('translates location slugs to county and city fields', () => {
    expect(buildSearchQuery({ location: 'broward-county' }).filter).toContain("CountyOrParish eq 'Broward County'")
    expect(buildSearchQuery({ location: 'fort-lauderdale' }).filter).toContain("City eq 'Fort Lauderdale'")
  })

  it('needs no request for an unknown location or impossible type', () => {
    expect(buildSearchQuery({ location: 'nowhere' }).filter).toBeNull()
    expect(buildSearchQuery({ category: 'residential', propertyTypes: ['office'] }).filter).toBeNull()
  })

  it('matches price ranges only against published prices', () => {
    const { filter } = buildSearchQuery({ minPrice: 500000, maxPrice: 900000 })
    expect(filter).toContain(
      "PropertyType ne 'Commercial Sale' or (MIAMIRE_ForSaleYN eq true and MIAMIRE_ForLeaseYN ne true)",
    )
    expect(filter).toContain('ListPrice ge 500000')
    expect(filter).toContain('ListPrice le 900000')
  })

  it('applies residential-only and commercial-only facts to the right categories', () => {
    expect(buildSearchQuery({ category: 'commercial', minBedrooms: 3 }).filter).not.toContain('BedroomsTotal')
    expect(buildSearchQuery({ category: 'residential', minBedrooms: 3 }).filter).toContain('BedroomsTotal ge 3')
    expect(buildSearchQuery({ category: 'residential', minUnits: 4 }).filter).not.toContain('NumberOfUnitsTotal')
    expect(buildSearchQuery({ category: 'commercial', minUnits: 4 }).filter).toContain('NumberOfUnitsTotal ge 4')
  })

  it('only searches addresses the owner allows to be displayed', () => {
    const { filter } = buildSearchQuery({ query: 'ocean' })
    expect(filter).toContain("InternetAddressDisplayYN eq true and contains(tolower(UnparsedAddress),'ocean')")
    expect(filter).toContain("contains(tolower(City),'ocean')")
  })

  it('orders by price only among published prices', () => {
    const published = 'MIAMIRE_ForSaleYN eq true and MIAMIRE_ForLeaseYN ne true'
    expect(buildSearchQuery({ sort: 'price-desc' }).filter).toContain(published)
    expect(buildSearchQuery({ sort: 'newest' }).filter).not.toContain(published)
  })

  it('requests the fields needed for attribution and dual-listing prices', () => {
    expect(SEARCH_FIELDS).toContain('MIAMIRE_AttributionContact')
    expect(SEARCH_FIELDS).toContain('MIAMIRE_ForSaleMLSNumber')
  })

  it('sorts as requested', () => {
    expect(buildSearchQuery({}).orderby).toBe('OnMarketDate desc,ListingKey asc')
    expect(buildSearchQuery({ sort: 'price-asc' }).orderby).toBe('ListPrice asc,ListingKey asc')
    expect(buildSearchQuery({ sort: 'size-desc', category: 'commercial' }).orderby).toBe(
      'BuildingAreaTotal desc,ListingKey asc',
    )
  })
})

describe('query safety', () => {
  it('escapes quotes in OData string literals', () => {
    expect(odataString("O'Brien")).toBe("'O''Brien'")
    expect(buildSearchQuery({ query: "o'brien" }).filter).toContain("'o''brien'")
  })

  it('drops terms containing OData syntax; what remains is only ever a quoted literal', () => {
    // "x')" and "(1" carry parentheses and are discarded; the rest are plain words.
    expect(searchTerms("x') or (1 eq 1")).toEqual(['or', 'eq', '1'])
    expect(searchTerms("x')")).toEqual([])
    expect(searchTerms('(miami)')).toEqual([])
    const { filter } = buildSearchQuery({ query: "x') or (1 eq 1" })
    expect(filter).toContain("contains(tolower(City),'or')")
    expect(filter).not.toContain("x')")
  })

  it('caps the number of search terms', () => {
    expect(searchTerms('a b c d e f g h')).toHaveLength(5)
  })

  it('requests only allow-listed fields', () => {
    for (const field of ['ShowingInstructions', 'PrivateRemarks', 'ListAgentEmail', 'ListingAgreement', 'OwnerName']) {
      expect(DETAIL_FIELDS).not.toContain(field)
      expect(SEARCH_FIELDS).not.toContain(field)
    }
    expect(SEARCH_FIELDS).not.toContain('PublicRemarks')
    expect(DETAIL_FIELDS).toContain('PublicRemarks')
  })

  it('looks up keys with the IDX guard', () => {
    const filter = listingKeyFilter(['a'.repeat(32)])
    expect(filter).toContain(idxGuardFilter())
    expect(filter).toContain(`ListingKey in ('${'a'.repeat(32)}')`)
  })
})

describe('pagination cap', () => {
  it('never offers pages beyond Bridge’s $skip limit', () => {
    const last = maxReachablePage(9)
    expect(last).toBe(1112)
    expect((last - 1) * 9).toBeLessThanOrEqual(BRIDGE_MAX_SKIP)
    expect(last * 9).toBeGreaterThan(BRIDGE_MAX_SKIP)
  })
})
