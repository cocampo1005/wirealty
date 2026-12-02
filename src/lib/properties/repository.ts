import { MlsPropertyRepository } from '@/lib/mls/mls-repository'
import { fixtureProperties } from './fixtures'
import { resolveListingSource } from './listing-source'
import { searchProperties } from './search'
import type { Property, PropertyRepository, PropertySearchFilters, PropertySearchResult } from './types'

/**
 * Listing data access.
 *
 * Routes and components call `getPropertyRepository()` and depend only on the
 * `PropertyRepository` interface. The source is chosen by `LISTINGS_SOURCE`
 * (see listing-source.ts):
 *   - bridge   → MlsPropertyRepository (live MIAMI IDX data, lib/mls/)
 *   - fixtures → development fixtures (sample-content mode only)
 *   - none     → empty repository ("search is being connected")
 * See MLS_INTEGRATION.md.
 */

/** Serves the development fixtures. Only ever used in sample-content mode. */
class FixturePropertyRepository implements PropertyRepository {
  readonly source = 'fixture' as const
  readonly isConfigured = true

  async search(filters: PropertySearchFilters): Promise<PropertySearchResult> {
    return searchProperties(fixtureProperties, filters)
  }

  async getBySlug(slug: string): Promise<Property | null> {
    return fixtureProperties.find((property) => property.slug === slug) ?? null
  }

  async getByIds(ids: string[]): Promise<Property[]> {
    return ids
      .map((id) => fixtureProperties.find((property) => property.id === id))
      .filter((property): property is Property => property !== undefined)
  }

  async getRelated(property: Property, limit = 3): Promise<Property[]> {
    const others = fixtureProperties.filter((p) => p.id !== property.id && p.category === property.category)
    const score = (p: Property) =>
      (p.propertyType === property.propertyType ? 2 : 0) +
      (p.address.city === property.address.city ? 1 : 0) +
      (p.intent === property.intent ? 1 : 0)
    return others.sort((a, b) => score(b) - score(a)).slice(0, limit)
  }
}

/**
 * Used on the public site until a real listing source is connected.
 * Returns nothing, so the UI shows its "integration pending" state rather
 * than fabricated inventory.
 */
class EmptyPropertyRepository implements PropertyRepository {
  readonly source = 'none' as const
  readonly isConfigured = false

  async search(filters: PropertySearchFilters): Promise<PropertySearchResult> {
    return { items: [], total: 0, page: 1, pageSize: filters.pageSize ?? 9, pageCount: 1 }
  }

  async getBySlug(): Promise<Property | null> {
    return null
  }

  async getByIds(): Promise<Property[]> {
    return []
  }

  async getRelated(): Promise<Property[]> {
    return []
  }
}

let repository: PropertyRepository | undefined

function createRepository(): PropertyRepository {
  switch (resolveListingSource()) {
    case 'bridge':
      return new MlsPropertyRepository()
    case 'fixtures':
      return new FixturePropertyRepository()
    default:
      return new EmptyPropertyRepository()
  }
}

export function getPropertyRepository(): PropertyRepository {
  repository ??= createRepository()
  return repository
}
