import { RateLimiter } from '@/lib/security/rate-limit'
import { TtlCache } from '@/lib/utils/ttl-cache'
import { queryProperties } from './bridge-client'
import { listingKeyFilter } from './query'

/**
 * Existence check for proxy.ts, so that listings which are gone (sold,
 * withdrawn, or no longer displayable under IDX rules) return a real 404
 * instead of a 200 "not found" page.
 *
 * Cost control:
 * - asks Bridge for the key field only (`$top=1`), under the same IDX guard
 *   the detail page uses;
 * - answers are remembered for 10 minutes, so repeat views of a listing make
 *   no extra request;
 * - prefetches skip the proxy entirely (see proxy.ts `missing` matcher);
 * - its own per-visitor limits (5-minute and hourly) stop one visitor from
 *   driving lookups;
 * - it is an optional request: when Bridge quota runs low it is skipped and
 *   the page decides instead.
 *
 * Proxy code does not share memory with page rendering, so this is a separate,
 * deliberately minimal request rather than a second copy of the detail fetch.
 */

const existsCache = new TtlCache<boolean>(10 * 60_000, 2_000)
const perVisitor = new RateLimiter(120, 5 * 60_000)
const perVisitorHourly = new RateLimiter(200, 60 * 60_000)

export type ExistenceResult = 'exists' | 'missing' | 'unknown'

export async function listingExists(key: string, visitor: string): Promise<ExistenceResult> {
  const cached = existsCache.get(key)
  if (cached !== undefined) return cached ? 'exists' : 'missing'
  // Over the limit: don't decide here; the page applies its own limit and response.
  if (!perVisitor.take(visitor) || !perVisitorHourly.take(visitor)) return 'unknown'
  try {
    const found = await existsCache.getOrLoad(key, async () => {
      const { records } = await queryProperties({ filter: listingKeyFilter([key]), select: ['ListingKey'], top: 1 }, { optional: true })
      return records.length > 0
    })
    return found ? 'exists' : 'missing'
  } catch {
    // Bridge unavailable: let the page render and handle it (fail open, never fail closed).
    return 'unknown'
  }
}
