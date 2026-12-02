import { BridgeUnavailableError } from '@/lib/mls/bridge-client'
import { isMlsHostAllowed, requestHost } from '@/lib/properties/listing-source'
import { getPropertyRepository } from '@/lib/properties/repository'
import { allowListingRequest } from '@/lib/security/rate-limit'

/**
 * GET /api/properties?ids=a,b,c
 *
 * Resolves saved-property ids (kept in the visitor's browser) to current
 * listing data. Ids that no longer exist are simply absent from the response,
 * which lets the Saved page flag them as unavailable.
 *
 * This is not a general listing API: it accepts only a short list of
 * well-formed ids, only from this site's own pages, and is rate-limited per
 * visitor, so it cannot be used to relay or scrape the MLS feed. The response
 * contains only the normalized, display-safe fields the site already shows.
 */

const MAX_IDS = 24
const ID = /^[A-Za-z0-9_-]{1,80}$/

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  })
}

/** Accept browser requests from this site only (fetch metadata, then Origin). */
function isSameOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin'
  const origin = request.headers.get('origin')
  if (origin) return origin === new URL(request.url).origin
  // Non-browser clients send neither header.
  return false
}

export async function GET(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'forbidden' }, 403)
  if (!allowListingRequest('saved', request.headers)) return json({ error: 'rate_limited' }, 429)

  const raw = new URL(request.url).searchParams.get('ids') ?? ''
  if (raw.length > 2_000) return json({ error: 'invalid' }, 400)
  const ids = [...new Set(raw.split(',').map((id) => id.trim()).filter((id) => ID.test(id)))].slice(0, MAX_IDS)

  const repository = getPropertyRepository()
  // MLS data is licensed for the declared domain only (Schedule B).
  if (repository.source === 'mls' && !isMlsHostAllowed(requestHost(request.headers))) return json({ properties: [] })

  try {
    const properties = ids.length > 0 ? await repository.getByIds(ids) : []
    return json({ properties })
  } catch (error) {
    if (error instanceof BridgeUnavailableError) return json({ error: 'unavailable' }, 503)
    throw error
  }
}
