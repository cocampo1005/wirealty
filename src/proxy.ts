import { NextResponse, type NextRequest } from 'next/server'
import { getArea } from '@/content/communities'
import { getPortfolioTransaction } from '@/content/portfolio'
import { listingExists } from '@/lib/mls/listing-exists'
import { parseListingSlug } from '@/lib/mls/slug'
import { fixtureProperties } from '@/lib/properties/fixtures'
import { isMlsHostAllowed, requestHost, resolveListingSource } from '@/lib/properties/listing-source'
import { clientAddress } from '@/lib/security/rate-limit'

/**
 * Returns a real HTTP 404 for detail URLs that do not exist.
 *
 * Detail pages stream their content, and a streamed response has already
 * started with a 200 status by the time the page discovers the record is
 * missing. Checking the slug here — before rendering — keeps status codes
 * accurate for search engines and analytics.
 *
 * Area, portfolio and fixture slugs are static lists. Live MLS listings get a
 * minimal, cached existence check (lib/mls/listing-exists.ts); prefetch
 * requests never reach this proxy (see `config.matcher`), and if Bridge cannot
 * be reached the request continues to the page, which handles it.
 */
export async function proxy(request: NextRequest) {
  const [, section, slug, ...rest] = request.nextUrl.pathname.split('/')
  if (!slug || rest.length > 0) return NextResponse.next()

  let exists = true
  if (section === 'areas') {
    exists = Boolean(getArea(slug))
  } else if (section === 'portfolio') {
    exists = Boolean(getPortfolioTransaction(slug))
  } else if (section === 'listings' && slug !== 'saved') {
    exists = await listingRouteExists(request, slug)
  }

  if (exists) return NextResponse.next()

  // Rewriting to a path no route matches renders the standard not-found page with a 404 status.
  return NextResponse.rewrite(new URL('/_not-found-proxy', request.url))
}

async function listingRouteExists(request: NextRequest, slug: string): Promise<boolean> {
  const source = resolveListingSource()
  if (source === 'fixtures') return fixtureProperties.some((property) => property.slug === slug)
  if (source !== 'bridge') return false

  const key = parseListingSlug(slug)
  // Malformed URLs, and any MLS URL on a host not licensed to show MLS data.
  if (!key || !isMlsHostAllowed(requestHost(request.headers))) return false
  return (await listingExists(key, clientAddress(request.headers))) !== 'missing'
}

export const config = {
  matcher: [
    {
      source: '/:section(areas|portfolio|listings)/:slug',
      // Link prefetches are skipped: they must not trigger MLS lookups.
      missing: [{ type: 'header', key: 'next-router-prefetch' }],
    },
  ],
}
