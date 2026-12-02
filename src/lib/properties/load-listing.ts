import 'server-only'
import { headers } from 'next/headers'
import { connection } from 'next/server'
import { cache } from 'react'
import { BridgeUnavailableError } from '@/lib/mls/bridge-client'
import { allowListingRequest } from '@/lib/security/rate-limit'
import { isMlsHostAllowed, requestHost } from './listing-source'
import { getPropertyRepository } from './repository'
import type { Property } from './types'

export type ListingLookup =
  | { status: 'found'; property: Property }
  | { status: 'not-found' }
  | { status: 'unavailable'; reason: 'busy' | 'too-many-requests' }

/**
 * Loads one listing for a detail page. Wrapped in React `cache`, so the
 * page and its metadata share a single lookup (and a single rate-limit
 * charge) per request; the repository's own cache de-duplicates across
 * requests.
 */
export const loadListing = cache(async (slug: string): Promise<ListingLookup> => {
  // Listing data is always fetched per request, never during prerendering.
  await connection()
  const repository = getPropertyRepository()
  if (repository.source === 'mls') {
    const requestHeaders = await headers()
    // MLS data is licensed for the declared domain only (Schedule B).
    if (!isMlsHostAllowed(requestHost(requestHeaders))) return { status: 'not-found' }
    if (!allowListingRequest('detail', requestHeaders)) {
      return { status: 'unavailable', reason: 'too-many-requests' }
    }
  }
  try {
    const property = await repository.getBySlug(slug)
    return property ? { status: 'found', property } : { status: 'not-found' }
  } catch (error) {
    if (error instanceof BridgeUnavailableError) return { status: 'unavailable', reason: 'busy' }
    throw error
  }
})
