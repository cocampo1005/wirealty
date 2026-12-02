import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildListingSlug, parseListingSlug } from '@/lib/mls/slug'
import { parseListingsQuery } from '@/lib/properties/search-params'
import { RateLimiter, clientAddress } from '@/lib/security/rate-limit'
import { TtlCache } from '@/lib/utils/ttl-cache'

describe('listing slugs', () => {
  const key = 'abcdef'.padEnd(32, '0')

  it('round-trips the ListingKey', () => {
    expect(parseListingSlug(buildListingSlug(key, '12 Ocean Dr Hollywood'))).toBe(key)
    expect(parseListingSlug(key)).toBe(key)
  })

  it('rejects malformed or oversized slugs', () => {
    expect(parseListingSlug('sample-two-story-home-weston')).toBeNull()
    expect(parseListingSlug(`x-${key.toUpperCase()}`)).toBeNull()
    expect(parseListingSlug(`${'a-'.repeat(80)}${key}`)).toBeNull()
    expect(parseListingSlug(`../${key}`)).toBeNull()
  })
})

describe('search URL validation', () => {
  it('drops out-of-range numbers and malformed locations', () => {
    const { filters } = parseListingsQuery({
      beds: '999',
      minPrice: '1e20',
      page: '-3',
      minSqft: 'NaN',
      location: '../../x',
      type: 'office,bogus',
    })
    expect(filters.minBedrooms).toBeUndefined()
    expect(filters.minPrice).toBeUndefined()
    expect(filters.page).toBeUndefined()
    expect(filters.minSqFt).toBeUndefined()
    expect(filters.location).toBeUndefined()
    expect(filters.propertyTypes).toEqual(['office'])
  })

  it('strips syntax characters from free text', () => {
    const { filters } = parseListingsQuery({ q: "  O'Brien (St) <script>  " })
    expect(filters.query).toBe("O'Brien St script")
  })
})

describe('TtlCache', () => {
  it('runs a load once for concurrent callers', async () => {
    const cache = new TtlCache<number>(1000, 10)
    const load = vi.fn(async () => 42)
    const results = await Promise.all([cache.getOrLoad('k', load), cache.getOrLoad('k', load)])
    expect(results).toEqual([42, 42])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('expires entries and evicts the least recently used', async () => {
    let now = 0
    const cache = new TtlCache<string>(100, 2, () => now)
    cache.set('a', 'A')
    cache.set('b', 'B')
    cache.get('a')
    cache.set('c', 'C')
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe('A')
    now = 200
    expect(cache.get('a')).toBeUndefined()
  })

  it('does not cache failures', async () => {
    const cache = new TtlCache<number>(1000, 10)
    await expect(cache.getOrLoad('k', async () => Promise.reject(new Error('x')))).rejects.toThrow('x')
    expect(await cache.getOrLoad('k', async () => 7)).toBe(7)
  })
})

describe('RateLimiter', () => {
  it('limits per key within a sliding window', () => {
    let now = 0
    const limiter = new RateLimiter(2, 1000, () => now)
    expect(limiter.take('a')).toBe(true)
    expect(limiter.take('a')).toBe(true)
    expect(limiter.take('a')).toBe(false)
    expect(limiter.take('b')).toBe(true)
    now = 1001
    expect(limiter.take('a')).toBe(true)
  })

  it('reads the client address from proxy headers', () => {
    // A client-supplied first entry is ignored; the proxy-appended last entry is used.
    expect(clientAddress(new Headers({ 'x-forwarded-for': 'forged-by-client, 203.0.113.5' }))).toBe('203.0.113.5')
    expect(clientAddress(new Headers({ 'x-forwarded-for': '203.0.113.5' }))).toBe('203.0.113.5')
    expect(clientAddress(new Headers())).toBe('unknown')
  })
})

describe('listing source selection', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function source(env: Record<string, string | undefined>) {
    vi.resetModules()
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value as string)
    const { resolveListingSource } = await import('@/lib/properties/listing-source')
    return resolveListingSource()
  }

  const creds = {
    BRIDGE_SERVER_TOKEN: 'test-token',
    BRIDGE_DATASET_ID: 'test',
    BRIDGE_API_BASE_URL: 'https://example.test/api',
  }

  it('does not enable live data just because credentials exist', async () => {
    expect(await source({ ...creds, NODE_ENV: 'production', NEXT_PUBLIC_SHOW_SAMPLE_CONTENT: '', LISTINGS_SOURCE: '' })).toBe(
      'none',
    )
  })

  it('uses Bridge only when requested explicitly and configured', async () => {
    expect(await source({ ...creds, LISTINGS_SOURCE: 'bridge' })).toBe('bridge')
    expect(await source({ BRIDGE_SERVER_TOKEN: '', LISTINGS_SOURCE: 'bridge' })).toBe('none')
  })

  it('never serves fixtures on the public site', async () => {
    expect(
      await source({ NODE_ENV: 'production', NEXT_PUBLIC_SHOW_SAMPLE_CONTENT: '', LISTINGS_SOURCE: 'fixtures' }),
    ).toBe('none')
    expect(await source({ NODE_ENV: 'development', NEXT_PUBLIC_SHOW_SAMPLE_CONTENT: '', LISTINGS_SOURCE: '' })).toBe(
      'fixtures',
    )
  })
})
