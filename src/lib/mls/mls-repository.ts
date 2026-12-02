import 'server-only'
import type {
  Property,
  PropertyRepository,
  PropertySearchFilters,
  PropertySearchResult,
} from '@/lib/properties/types'
import { TtlCache } from '@/lib/utils/ttl-cache'
import { queryProperties } from './bridge-client'
import { mapResoProperty } from './map-property'
import {
  BRIDGE_MAX_SKIP,
  DETAIL_FIELDS,
  SEARCH_FIELDS,
  buildSearchQuery,
  listingKeyFilter,
  maxReachablePage,
  odataString,
} from './query'
import { isListingKey, parseListingSlug } from './slug'

/**
 * Live MIAMI IDX listings from Bridge Interactive, queried on demand.
 *
 * Results are normalized immediately and held only briefly in memory (well
 * inside the MLS's 12-hour refresh requirement). There is no replication,
 * bulk download or on-disk storage of listing data.
 */

const MINUTE = 60_000
const searchCache = new TtlCache<PropertySearchResult>(5 * MINUTE, 300)
const detailCache = new TtlCache<Property | null>(10 * MINUTE, 500)
const listCache = new TtlCache<Property[]>(10 * MINUTE, 300)

const DEFAULT_PAGE_SIZE = 9
const MAX_PAGE_SIZE = 24
const MAX_IDS = 24

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

const mapList = (records: Record<string, unknown>[], mediaLimit: number) =>
  records
    .map((record) => mapResoProperty(record, { mediaLimit }))
    .filter((property): property is Property => property !== null)

export class MlsPropertyRepository implements PropertyRepository {
  readonly source = 'mls' as const
  readonly isConfigured = true

  async search(filters: PropertySearchFilters): Promise<PropertySearchResult> {
    const pageSize = clamp(Math.floor(filters.pageSize ?? DEFAULT_PAGE_SIZE), 1, MAX_PAGE_SIZE)
    const lastReachable = maxReachablePage(pageSize)
    const page = clamp(Math.floor(filters.page ?? 1), 1, lastReachable)
    const { filter, orderby } = buildSearchQuery(filters)
    const empty: PropertySearchResult = {
      items: [],
      total: 0,
      page: 1,
      pageSize,
      pageCount: 1,
      retrievedAt: new Date().toISOString(),
    }
    if (!filter) return empty

    const cacheKey = JSON.stringify([filter, orderby, page, pageSize])
    return searchCache.getOrLoad(cacheKey, async () => {
      const fetchPage = (pageNumber: number) =>
        queryProperties({
          filter,
          orderby,
          select: SEARCH_FIELDS,
          top: pageSize,
          skip: (pageNumber - 1) * pageSize,
          count: true,
        })

      let current = page
      let result = await fetchPage(current)
      const total = result.count ?? result.records.length
      const pageCount = clamp(Math.ceil(total / pageSize), 1, lastReachable)
      // A page past the end (e.g. a stale shared link): serve the last page instead.
      if (current > pageCount && total > 0) {
        current = pageCount
        result = await fetchPage(current)
      }

      const reachable = Math.min(total, BRIDGE_MAX_SKIP + pageSize)
      return {
        items: mapList(result.records, 1),
        total,
        page: current,
        pageSize,
        pageCount,
        reachableTotal: reachable < total ? reachable : undefined,
        retrievedAt: new Date().toISOString(),
      }
    })
  }

  async getBySlug(slug: string): Promise<Property | null> {
    const key = parseListingSlug(slug)
    if (!key) return null
    return detailCache.getOrLoad(key, async () => {
      const { records } = await queryProperties({ filter: listingKeyFilter([key]), select: DETAIL_FIELDS, top: 1 })
      return records[0] ? mapResoProperty(records[0], { detail: true }) : null
    })
  }

  async getByIds(ids: string[]): Promise<Property[]> {
    const keys = [...new Set(ids.filter(isListingKey))].slice(0, MAX_IDS)
    if (keys.length === 0) return []
    const found = await listCache.getOrLoad(`ids:${[...keys].sort().join(',')}`, async () => {
      const { records } = await queryProperties({ filter: listingKeyFilter(keys), select: SEARCH_FIELDS, top: keys.length })
      return mapList(records, 1)
    })
    const byId = new Map(found.map((property) => [property.id, property]))
    return keys.map((key) => byId.get(key)).filter((property): property is Property => property !== undefined)
  }

  async getRelated(property: Property, limit = 3): Promise<Property[]> {
    const { filter, orderby } = buildSearchQuery({
      category: property.category,
      propertyTypes: [property.propertyType],
      intent: property.intent,
      location: property.address.citySlug,
    })
    if (!filter) return []
    const top = clamp(limit + 1, 1, 12)
    const related = await listCache.getOrLoad(`related:${property.id}:${top}`, async () => {
      // Optional: skipped first when Bridge quota runs low (the page then shows none).
      const { records } = await queryProperties(
        {
          filter: `(${filter}) and ListingKey ne ${odataString(property.id)}`,
          orderby,
          select: SEARCH_FIELDS,
          top,
        },
        { optional: true },
      )
      return mapList(records, 1)
    })
    return related.slice(0, limit)
  }
}
