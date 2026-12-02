/**
 * Sliding-window rate limiter (in memory, per server instance).
 *
 * Used for public listing search, listing detail views, the saved-properties
 * endpoint and the per-process Bridge request budget. A deployment that runs
 * several instances would need a shared store for exact limits.
 *
 * Memory is bounded: at most `maxKeys` keys, each holding at most `limit`
 * timestamps. Keys are kept in order of last activity, so when the table is
 * full the least recently active keys are dropped first — normally ones
 * whose window has already passed. Eviction runs in batches, so a request
 * never scans the whole table.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 10_000,
  ) {}

  /** Records an attempt; returns false when the key is over its limit. */
  take(key: string): boolean {
    const now = this.now()
    const recent = this.recent(key, now)
    // Re-inserting moves the key to the end: the Map stays ordered by last activity.
    this.hits.delete(key)
    const allowed = recent.length < this.limit
    if (allowed) recent.push(now)
    this.hits.set(key, recent)
    if (this.hits.size > this.maxKeys) this.evict()
    return allowed
  }

  /** Attempts still allowed for `key` in the current window (does not record one). */
  available(key: string): number {
    return Math.max(0, this.limit - this.recent(key, this.now()).length)
  }

  get size(): number {
    return this.hits.size
  }

  private recent(key: string, now: number): number[] {
    return (this.hits.get(key) ?? []).filter((time) => now - time < this.windowMs)
  }

  /** Drops the least recently active tenth of the table. */
  private evict(): void {
    let excess = this.hits.size - Math.floor(this.maxKeys * 0.9)
    for (const key of this.hits.keys()) {
      if (excess-- <= 0) break
      this.hits.delete(key)
    }
  }
}

/**
 * Visitor identity for per-visitor limits.
 *
 * The app cannot see the network peer, only request headers, and any header
 * can be forged unless the hosting proxy overwrites or appends it. Until that
 * has been verified on the production host (MLS_INTEGRATION.md §7), the
 * identity is best effort only; the per-process Bridge budget is what bounds
 * upstream usage either way.
 *
 *   CLIENT_IP_HEADER     unset: best effort — the last X-Forwarded-For entry,
 *                        else X-Real-IP (forgeable without a proxy that sets them)
 *                        set: the header the verified proxy sets, e.g.
 *                        x-forwarded-for or x-real-ip
 *   TRUSTED_PROXY_COUNT  with x-forwarded-for: how many trusted proxies append
 *                        to it (default 1, i.e. the last entry)
 *
 * Values that are not IP addresses collapse to "unknown". IPv6 addresses are
 * grouped by /64 (one household or server) only when the header is trusted.
 */
export function clientAddress(headers: Headers): string {
  const configured = process.env.CLIENT_IP_HEADER?.trim().toLowerCase()
  if (configured) {
    const value = headers.get(configured)
    const hops = Math.max(1, Math.floor(Number(process.env.TRUSTED_PROXY_COUNT) || 1))
    const raw = configured === 'x-forwarded-for' ? forwardedEntries(value).at(-hops) : value
    const ip = normalizeIp(raw)
    return ip ? ipv6Prefix64(ip) ?? ip : 'unknown'
  }
  return normalizeIp(forwardedEntries(headers.get('x-forwarded-for')).at(-1) ?? headers.get('x-real-ip')) ?? 'unknown'
}

function forwardedEntries(value: string | null): string[] {
  return (value ?? '').split(',').map((part) => part.trim()).filter(Boolean)
}

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/

/** A bare, lower-case IP address, or null. Strips ports, brackets and IPv4-mapped prefixes. */
export function normalizeIp(value: string | null | undefined): string | null {
  let ip = value?.trim().toLowerCase()
  if (!ip || ip.length > 64) return null
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip)
  if (bracketed) ip = bracketed[1]
  else if (/^[\d.]+:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(':'))
  ip = ip.replace(/%[\w.-]+$/, '')
  if (ip.startsWith('::ffff:') && IPV4.test(ip.slice(7))) ip = ip.slice(7)
  if (IPV4.test(ip)) return ip
  return expandIpv6(ip) ? ip : null
}

function expandIpv6(ip: string): string[] | null {
  if (!/^[0-9a-f:]+$/.test(ip) || !ip.includes(':')) return null
  const halves = ip.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const fill = 8 - head.length - tail.length
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...tail]
  return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups : null
}

/** "2001:db8:1:2::/64" for an IPv6 address; null for IPv4. */
function ipv6Prefix64(ip: string): string | null {
  const groups = expandIpv6(ip)
  return groups ? `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')}::/64` : null
}

const MINUTE = 60_000

/** Per-visitor limits for public listing operations. */
export const listingLimits = {
  search: new RateLimiter(60, 5 * MINUTE),
  detail: new RateLimiter(120, 5 * MINUTE),
  saved: new RateLimiter(30, 5 * MINUTE),
  /** Shared by all three, so no one visitor can spend a large share of the hourly Bridge budget. */
  hourly: new RateLimiter(200, 60 * MINUTE),
}

/** Short-window limit for the operation, then the shared hourly cap. */
export function allowListingRequest(kind: 'search' | 'detail' | 'saved', headers: Headers): boolean {
  const visitor = clientAddress(headers)
  return listingLimits[kind].take(visitor) && listingLimits.hourly.take(visitor)
}
