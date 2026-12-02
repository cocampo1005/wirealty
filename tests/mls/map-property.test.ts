import { describe, expect, it } from 'vitest'
import { mapResoProperty } from '@/lib/mls/map-property'
import { parseListingSlug } from '@/lib/mls/slug'
import { priceLabel, propertyTitle, statusLabel, streetAddress } from '@/lib/properties/labels'
import { commercialRecord, fakeKey, resoRecord } from '../support/reso'

describe('mapResoProperty — residential', () => {
  it('maps a displayable single-family listing', () => {
    const key = fakeKey(101)
    const property = mapResoProperty(resoRecord({ ListingKey: key }), { detail: true })!
    expect(property).not.toBeNull()
    expect(property.id).toBe(key)
    expect(property.source).toBe('mls')
    expect(property.category).toBe('residential')
    expect(property.propertyType).toBe('single-family')
    expect(property.intent).toBe('sale')
    expect(property.availability).toEqual({ sale: true, lease: false })
    expect(property.address.line1).toBe('100 Example Ave')
    expect(property.address.citySlug).toBe('weston')
    expect(property.coordinates).toEqual({ lat: 26.1, lng: -80.4 })
    expect(property.price).toEqual({ amount: 750000 })
    expect(property.residential).toMatchObject({ bedrooms: 4, bathrooms: 3, livingAreaSqFt: 2400 })
    expect(parseListingSlug(property.slug)).toBe(key)
    expect(property.slug).toContain('100-example-ave-weston')
  })

  it('keeps the attribution contact selected by the listing broker', () => {
    const property = mapResoProperty(resoRecord({ MIAMIRE_AttributionContact: 'agent@example.test' }))!
    expect(property.attribution?.selectedContact).toBe('agent@example.test')
  })

  it('keeps attribution for the listing firm, agent and phone', () => {
    const property = mapResoProperty(resoRecord())!
    expect(property.attribution).toMatchObject({
      mlsNumber: 'T0000001',
      listingOffice: 'Synthetic Realty Group',
      listingOfficePhone: '555-010-0000',
      listingAgent: 'Test Agent',
      lastUpdated: '2026-11-20T15:00:00Z',
    })
  })

  it('keeps only https photos from MLS hosts, in feed order, unaltered', () => {
    const property = mapResoProperty(resoRecord())!
    expect(property.media.map((m) => m.src)).toEqual([
      'https://dvvjkgh94f2v6.cloudfront.net/test/a.jpg',
      'https://dvvjkgh94f2v6.cloudfront.net/test/b.jpg',
    ])
    expect(property.media.every((m) => m.remote)).toBe(true)
    expect(property.media[0].alt).toBe('Front')
    expect(mapResoProperty(resoRecord(), { mediaLimit: 1 })!.media).toHaveLength(1)
  })

  it('never carries restricted fields into the normalized record', () => {
    const json = JSON.stringify(mapResoProperty(resoRecord(), { detail: true }))
    expect(json).not.toContain('SECRET-SHOWING')
    expect(json).not.toContain('SECRET-REMARKS')
    expect(json).not.toContain('secret-agent@example.com')
  })

  it('includes public remarks only on detail views', () => {
    const record = resoRecord({ PublicRemarks: 'Synthetic remarks.' })
    expect(mapResoProperty(record)!.description).toEqual([])
    expect(mapResoProperty(record, { detail: true })!.description).toEqual(['Synthetic remarks.'])
  })

  it('shows the rent period only when the listing states it', () => {
    const monthly = mapResoProperty(
      resoRecord({ PropertyType: 'Residential Lease', ListPrice: 3200, LeaseAmountFrequency: 'Monthly' }),
    )!
    expect(monthly.intent).toBe('lease')
    expect(monthly.price).toEqual({ amount: 3200, period: 'month' })
    expect(priceLabel(monthly)).toBe('$3,200 / mo')

    const unstated = mapResoProperty(resoRecord({ PropertyType: 'Residential Lease', ListPrice: 3200 }))!
    expect(unstated.price).toEqual({ amount: 3200 })
  })

  it('maps apartments, condos and townhouses', () => {
    const type = (subtype: string) =>
      mapResoProperty(resoRecord({ PropertyType: 'Residential Lease', PropertySubType: subtype }))?.propertyType
    expect(type('Apartment')).toBe('apartment')
    expect(type('Efficiency')).toBe('apartment')
    expect(type('Condominium')).toBe('condo')
    expect(type('Townhouse')).toBe('townhouse')
  })
})

describe('mapResoProperty — withheld addresses', () => {
  const hidden = (overrides = {}) =>
    mapResoProperty(resoRecord({ InternetAddressDisplayYN: false, PropertySubType: 'Condominium', City: 'Miami', ...overrides }), {
      detail: true,
    })!

  it('removes street, unit and coordinates and uses a generic title', () => {
    const property = hidden({ UnitNumber: '12B' })
    expect(property.addressHidden).toBe(true)
    expect(property.address.line1).toBe('')
    expect(property.address.unit).toBeUndefined()
    expect(property.coordinates).toBeUndefined()
    expect(property.title).toBe('Condo in Miami')
    expect(propertyTitle(property)).toBe('Condo in Miami')
    expect(streetAddress(property)).toBe('')
  })

  it('keeps the street out of the slug, photo alt text and every serialized field', () => {
    const property = hidden()
    expect(property.slug).not.toContain('example')
    expect(property.slug.startsWith('condo-miami-')).toBe(true)
    const json = JSON.stringify(property)
    expect(json).not.toContain('Example')
    expect(json).not.toContain('26.1')
    expect(json).not.toContain('-80.4')
  })

  it('treats a missing display flag as withheld', () => {
    expect(mapResoProperty(resoRecord({ InternetAddressDisplayYN: null }))!.addressHidden).toBe(true)
  })
})

describe('mapResoProperty — IDX guard and unsupported types', () => {
  it.each([
    ['not IDX participating', { IDXParticipationYN: false }],
    ['IDX flag missing', { IDXParticipationYN: null }],
    ['internet display off', { InternetEntireListingDisplayYN: false }],
    ['MLS-only', { MIAMIRE_MLSOnlyYN: true }],
    ['deleted', { MIAMIRE_IsDeleted: true }],
    ['pending', { StandardStatus: 'Pending' }],
    ['under contract', { StandardStatus: 'Active Under Contract' }],
    ['coming soon', { StandardStatus: 'Coming Soon' }],
    ['sold', { StandardStatus: 'Closed' }],
    ['malformed key', { ListingKey: 'not-a-key' }],
  ])('rejects a listing that is %s', (_, overrides) => {
    expect(mapResoProperty(resoRecord(overrides))).toBeNull()
  })

  it.each([
    ['Residential', 'Mobile Home'],
    ['Commercial Sale', 'Hotel/Motel'],
    ['Commercial Sale', 'Special Purpose'],
    ['Commercial Land', 'Commercial'],
    ['Business Opportunity', 'Retail'],
    ['Land/Boat Docks', 'Residential'],
  ])('excludes unsupported type %s / %s', (PropertyType, PropertySubType) => {
    expect(mapResoProperty(resoRecord({ PropertyType, PropertySubType }))).toBeNull()
  })
})

describe('mapResoProperty — commercial', () => {
  it('shows the price of a listing MIAMI flags as for sale only', () => {
    const property = mapResoProperty(commercialRecord({ MIAMIRE_ForSaleYN: true }))!
    expect(property.category).toBe('commercial')
    expect(property.propertyType).toBe('office')
    expect(property.availability).toEqual({ sale: true, lease: false })
    expect(property.price).toEqual({ amount: 1234567 })
    expect(statusLabel(property)).toBe('For Sale')
    expect(property.commercial?.buildingSizeSqFt).toBe(12000)
  })

  it('claims neither sale nor lease, and hides the figure, when no flag is set', () => {
    // "Commercial Sale" is a record class; unflagged records often hold lease rates.
    const property = mapResoProperty(commercialRecord({ ListPrice: 24 }))!
    expect(property.availability).toEqual({ sale: false, lease: false })
    expect(property.price).toBeUndefined()
    expect(priceLabel(property)).toBe('Contact for pricing')
    expect(statusLabel(property)).toBe('Available')
    expect(JSON.stringify(property)).not.toMatch(/"amount"/)
  })

  it('never displays or infers a commercial lease rate', () => {
    const property = mapResoProperty(commercialRecord({ MIAMIRE_ForLeaseYN: true, ListPrice: 28 }))!
    expect(property.intent).toBe('lease')
    expect(property.availability).toEqual({ sale: false, lease: true })
    expect(property.price).toBeUndefined()
    expect(property.priceNote).toBe('Contact for lease rate')
    expect(priceLabel(property)).toBe('Contact for lease rate')
    expect(statusLabel(property)).toBe('For Lease')
    expect(JSON.stringify(property)).not.toMatch(/"amount"/)
  })

  it('uses the lease-rate note even when no figure is supplied', () => {
    const property = mapResoProperty(commercialRecord({ MIAMIRE_ForLeaseYN: true, ListPrice: null }))!
    expect(priceLabel(property)).toBe('Contact for lease rate')
  })

  it('keeps sale and lease availability independently for dual listings', () => {
    const property = mapResoProperty(commercialRecord({ MIAMIRE_ForLeaseYN: true, MIAMIRE_ForSaleYN: true }))!
    expect(property.availability).toEqual({ sale: true, lease: true })
    expect(property.intent).toBe('sale')
    expect(property.price).toBeUndefined()
    expect(priceLabel(property)).toBe('Contact for pricing')
    expect(statusLabel(property)).toBe('For Sale or Lease')
  })

  it('shows the sale price of a dual listing when this record is the sale listing', () => {
    const property = mapResoProperty(
      commercialRecord({
        MIAMIRE_ForLeaseYN: true,
        MIAMIRE_ForSaleYN: true,
        ListingId: 'T0000042',
        MIAMIRE_ForSaleMLSNumber: 'T0000042',
        MIAMIRE_ForLeaseMLSNumber: 'T0000043',
      }),
    )!
    expect(property.price).toEqual({ amount: 1234567, qualifier: 'sale' })
    expect(priceLabel(property)).toBe('$1,234,567 sale price')
  })

  it('hides the figure of a dual listing when this record is the lease listing', () => {
    const property = mapResoProperty(
      commercialRecord({
        MIAMIRE_ForLeaseYN: true,
        MIAMIRE_ForSaleYN: true,
        ListingId: 'T0000043',
        MIAMIRE_ForSaleMLSNumber: 'T0000042',
        MIAMIRE_ForLeaseMLSNumber: 'T0000043',
        ListPrice: 30,
      }),
    )!
    expect(property.price).toBeUndefined()
    expect(priceLabel(property)).toBe('Contact for pricing')
  })

  it('treats 2–4 unit residential income as multifamily investment property', () => {
    const property = mapResoProperty(
      resoRecord({ PropertyType: 'Residential Income', PropertySubType: 'Triplex', LivingArea: 3100, NumberOfUnitsTotal: 3 }),
    )!
    expect(property.category).toBe('commercial')
    expect(property.propertyType).toBe('multifamily')
    expect(property.commercial).toMatchObject({ unitCount: 3, buildingSizeSqFt: 3100 })
    expect(property.residential).toBeUndefined()
  })

  it('files flex space under industrial (MIAMI has no warehouse subtype)', () => {
    expect(mapResoProperty(commercialRecord({ PropertySubType: 'Flex Space' }))!.propertyType).toBe('industrial')
  })
})
