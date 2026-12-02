/**
 * Synthetic RESO records for tests. Every value is invented — no MLS data.
 */
import type { ResoRecord } from '@/lib/mls/map-property'

let counter = 0

/** A deterministic, valid-looking 32-character hex ListingKey. */
export function fakeKey(seed = ++counter): string {
  return seed.toString(16).padStart(32, '0')
}

export function resoRecord(overrides: ResoRecord = {}): ResoRecord {
  return {
    ListingKey: fakeKey(),
    ListingId: 'T0000001',
    StandardStatus: 'Active',
    PropertyType: 'Residential',
    PropertySubType: 'Single Family Residence',
    ListPrice: 750000,
    StreetNumber: '100',
    StreetName: 'Example',
    StreetSuffix: 'Ave',
    UnparsedAddress: '100 Example Ave, Weston FL 33326',
    City: 'Weston',
    CountyOrParish: 'Broward County',
    StateOrProvince: 'FL',
    PostalCode: '33326',
    Latitude: 26.1,
    Longitude: -80.4,
    BedroomsTotal: 4,
    BathroomsTotalDecimal: 3,
    LivingArea: 2400,
    YearBuilt: 2004,
    ListOfficeName: 'Synthetic Realty Group',
    ListOfficePhone: '555-010-0000',
    ListAgentFullName: 'Test Agent',
    OnMarketDate: '2026-11-01',
    ModificationTimestamp: '2026-11-20T15:00:00Z',
    IDXParticipationYN: true,
    InternetEntireListingDisplayYN: true,
    InternetAddressDisplayYN: true,
    MIAMIRE_MLSOnlyYN: false,
    MIAMIRE_IsDeleted: false,
    Media: [
      { MediaCategory: 'Photo', Order: 2, MediaURL: 'https://dvvjkgh94f2v6.cloudfront.net/test/b.jpg' },
      { MediaCategory: 'Photo', Order: 1, MediaURL: 'https://dvvjkgh94f2v6.cloudfront.net/test/a.jpg', ShortDescription: 'Front' },
      { MediaCategory: 'Photo', Order: 3, MediaURL: 'https://evil.example.com/c.jpg' },
      { MediaCategory: 'Photo', Order: 4, MediaURL: 'http://cdn.rets.ly/insecure.jpg' },
    ],
    // Fields that must never surface in normalized output:
    ShowingInstructions: 'SECRET-SHOWING',
    PrivateRemarks: 'SECRET-REMARKS',
    ListAgentEmail: 'secret-agent@example.com',
    ...overrides,
  }
}

export function commercialRecord(overrides: ResoRecord = {}): ResoRecord {
  return resoRecord({
    PropertyType: 'Commercial Sale',
    PropertySubType: 'Office',
    ListPrice: 1234567,
    BuildingAreaTotal: 12000,
    BedroomsTotal: undefined,
    BathroomsTotalDecimal: undefined,
    City: 'Fort Lauderdale',
    CountyOrParish: 'Broward County',
    ...overrides,
  })
}
