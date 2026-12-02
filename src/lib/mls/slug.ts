import { slugify } from '@/lib/properties/search'

/**
 * Listing URLs: "<readable-part>-<ListingKey>", e.g.
 * "/listings/1200-example-ave-fort-lauderdale-3f2a…". The readable part never
 * contains a street address the owner has withheld — it falls back to the
 * property type and city.
 */
const LISTING_KEY = /^[a-f0-9]{32}$/
const MLS_SLUG = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?([a-f0-9]{32})$/

export function isListingKey(value: string): boolean {
  return LISTING_KEY.test(value)
}

export function buildListingSlug(listingKey: string, readable: string): string {
  const prefix = slugify(readable).slice(0, 80).replace(/-+$/, '')
  return prefix ? `${prefix}-${listingKey}` : listingKey
}

/** Returns the ListingKey embedded in a slug, or null when the slug is malformed. */
export function parseListingSlug(slug: string): string | null {
  if (slug.length > 140) return null
  const match = MLS_SLUG.exec(slug)
  return match ? match[1] : null
}
