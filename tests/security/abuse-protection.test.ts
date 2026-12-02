import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimiter, clientAddress, normalizeIp } from '@/lib/security/rate-limit'

// Documentation-only addresses (RFC 5737 / RFC 3849); no real visitor data.
const REAL = '198.51.100.20'
const FORGED = '203.0.113.77'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('RateLimiter memory bounds', () => {
  it('stays within maxKeys across tens of thousands of unique visitors', () => {
    const limiter = new RateLimiter(120, 5 * 60_000, Date.now, 10_000)
    const started = performance.now()
    for (let i = 0; i < 50_000; i++) limiter.take(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`)
    const elapsed = performance.now() - started
    expect(limiter.size).toBeLessThanOrEqual(10_000)
    // Batched eviction: no full-table scan per request (the old code took ~2.7 ms per call here).
    expect(elapsed).toBeLessThan(1_500)
  })

  it('stores at most `limit` timestamps for one busy key', () => {
    let now = 0
    const limiter = new RateLimiter(5, 1000, () => now)
    for (let i = 0; i < 10_000; i++) limiter.take('busy')
    expect(limiter.available('busy')).toBe(0)
    now = 1001
    expect(limiter.available('busy')).toBe(5)
  })

  it('keeps a recently active visitor blocked while newer keys churn the table', () => {
    let now = 0
    const limiter = new RateLimiter(2, 60_000, () => now, 100)
    limiter.take('victim')
    limiter.take('victim')
    for (let i = 0; i < 80; i++) limiter.take(`old-${i}`)
    now = 1
    expect(limiter.take('victim')).toBe(false) // a blocked attempt still counts as activity
    for (let i = 0; i < 60; i++) limiter.take(`new-${i}`) // overflows: the oldest keys go first
    expect(limiter.size).toBeLessThanOrEqual(100)
    expect(limiter.take('victim')).toBe(false)
  })
})

describe('shared hourly cap per visitor', () => {
  it('caps searches, detail views and saved lookups together at 200 an hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-02T15:00:00Z'))
    vi.resetModules()
    const { allowListingRequest } = await import('@/lib/security/rate-limit')
    const visitor = new Headers({ 'x-forwarded-for': REAL })
    const take = (kind: 'search' | 'detail' | 'saved', n: number) =>
      Array.from({ length: n }, () => allowListingRequest(kind, visitor)).filter(Boolean).length

    // Each short-window limit is respected and every allowed request counts toward the hour.
    expect(take('search', 60) + take('detail', 120) + take('saved', 20)).toBe(200)
    expect(allowListingRequest('saved', visitor)).toBe(false)
    vi.advanceTimersByTime(10 * 60_000)
    expect(allowListingRequest('search', visitor)).toBe(false)
    expect(allowListingRequest('search', new Headers({ 'x-forwarded-for': '198.51.100.21' }))).toBe(true)

    vi.advanceTimersByTime(51 * 60_000)
    expect(allowListingRequest('search', visitor)).toBe(true)
  })
})

describe('visitor identity (forwarding headers)', () => {
  const address = (headers: Record<string, string>) => clientAddress(new Headers(headers))

  it('defaults to best effort: last X-Forwarded-For entry, validated as an IP', () => {
    expect(address({ 'x-forwarded-for': `${FORGED}, ${REAL}` })).toBe(REAL)
    expect(address({ 'x-real-ip': REAL })).toBe(REAL)
    expect(address({ 'x-forwarded-for': 'not-an-ip' })).toBe('unknown')
    expect(address({ 'x-forwarded-for': 'a'.repeat(500) })).toBe('unknown')
    expect(address({})).toBe('unknown')
  })

  it('does not group IPv6 addresses while the source is unverified', () => {
    expect(address({ 'x-forwarded-for': '2001:db8:1:2::1' })).toBe('2001:db8:1:2::1')
  })

  it('uses only the configured trusted header and proxy position', () => {
    vi.stubEnv('CLIENT_IP_HEADER', 'x-forwarded-for')
    // A forged first entry is ignored; the proxy-appended entry is used.
    expect(address({ 'x-forwarded-for': `${FORGED}, ${REAL}`, 'x-real-ip': FORGED })).toBe(REAL)
    vi.stubEnv('TRUSTED_PROXY_COUNT', '2')
    expect(address({ 'x-forwarded-for': `${FORGED}, ${REAL}, 192.0.2.1` })).toBe(REAL)

    vi.stubEnv('CLIENT_IP_HEADER', 'x-real-ip')
    expect(address({ 'x-real-ip': REAL, 'x-forwarded-for': FORGED })).toBe(REAL)
    expect(address({ 'x-forwarded-for': FORGED })).toBe('unknown')
  })

  it('groups a trusted IPv6 address by its /64', () => {
    vi.stubEnv('CLIENT_IP_HEADER', 'x-real-ip')
    const a = address({ 'x-real-ip': '2001:db8:1:2:aaaa::1' })
    expect(a).toBe('2001:db8:1:2::/64')
    expect(address({ 'x-real-ip': '2001:0db8:0001:0002:bbbb:cccc:dddd:eeee' })).toBe(a)
  })

  it('normalizes ports, brackets and IPv4-mapped addresses', () => {
    expect(normalizeIp(`${REAL}:4433`)).toBe(REAL)
    expect(normalizeIp('[2001:db8::1]:443')).toBe('2001:db8::1')
    expect(normalizeIp(`::ffff:${REAL}`)).toBe(REAL)
    expect(normalizeIp('1.2.3.999')).toBeNull()
    expect(normalizeIp('2001:db8::1::2')).toBeNull()
  })
})

describe('licensed-host header', () => {
  const host = async (headers: Record<string, string>, env: Record<string, string> = {}) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
    const { requestHost } = await import('@/lib/properties/listing-source')
    return requestHost(new Headers(headers))
  }

  it('ignores a forged X-Forwarded-Host by default', async () => {
    expect(await host({ host: 'preview-abc.hostingersite.com', 'x-forwarded-host': 'wirealty.us' })).toBe(
      'preview-abc.hostingersite.com',
    )
  })

  it('uses X-Forwarded-Host only when configured', async () => {
    const env = { MLS_HOST_HEADER: 'x-forwarded-host' }
    expect(await host({ host: 'internal:3000', 'x-forwarded-host': 'wirealty.us, other' }, env)).toBe('wirealty.us')
    expect(await host({ host: 'wirealty.us' }, env)).toBeNull()
  })
})

describe('robots.txt', () => {
  it('keeps crawlers out of filtered searches but not listings', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_SHOW_SAMPLE_CONTENT', 'false')
    const { default: robots } = await import('@/app/robots')
    const [rule] = [robots().rules].flat()
    expect(rule.allow).toBe('/')
    expect(rule.disallow).toEqual(expect.arrayContaining(['/api/', '/listings?']))
    expect(rule.disallow).not.toContain('/listings')
    expect(rule.disallow).not.toContain('/listings/')
  })
})

describe('proxy diagnostics endpoint', () => {
  const KEY = 'synthetic-diagnostics-key-0123456789'
  beforeEach(() => vi.resetModules())

  const call = async (headers: Record<string, string>) => {
    const { GET } = await import('@/app/api/diagnostics/proxy/route')
    return GET(new Request('https://wirealty.us/api/diagnostics/proxy', { headers }))
  }

  it('is a 404 unless enabled and called with the key', async () => {
    expect((await call({ 'x-diagnostics-key': KEY })).status).toBe(404)
    vi.stubEnv('PROXY_DIAGNOSTICS_KEY', KEY)
    expect((await call({})).status).toBe(404)
    expect((await call({ 'x-diagnostics-key': `${KEY}x` })).status).toBe(404)
    vi.stubEnv('PROXY_DIAGNOSTICS_KEY', 'short')
    expect((await call({ 'x-diagnostics-key': 'short' })).status).toBe(404)
  })

  it('reports how headers arrive without echoing any address', async () => {
    vi.stubEnv('PROXY_DIAGNOSTICS_KEY', KEY)
    vi.stubEnv('NODE_ENV', 'production')
    const response = await call({
      'x-diagnostics-key': KEY,
      'x-diagnostics-expect-ip': REAL,
      'x-forwarded-for': `${FORGED}, ${REAL}`,
      'x-forwarded-host': 'probe.invalid',
      host: 'wirealty.us',
    })
    const text = await response.text()
    expect(text).not.toContain(REAL)
    expect(text).not.toContain(FORGED)
    expect(text).not.toContain(KEY)
    const body = JSON.parse(text)
    expect(body.forwardedFor).toMatchObject({ entries: 2, first: { isProbe: true }, last: { isExpected: true, isProbe: false } })
    expect(body.host).toMatchObject({ hostIsLicensed: true, forwardedHostIsProbe: true, forwardedHostIsLicensed: false })
    expect(body.configured).toMatchObject({ mlsHostHeader: 'host', mlsHostAllowedNow: true })
  })
})
