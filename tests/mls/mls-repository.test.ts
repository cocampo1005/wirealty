import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BridgePage, BridgeQuery, QueryOptions } from '@/lib/mls/bridge-client'
import { buildListingSlug } from '@/lib/mls/slug'
import { commercialRecord, fakeKey, resoRecord } from '../support/reso'

// The repository talks to Bridge only through queryProperties; replace it with a stub.
const queryProperties = vi.fn<(query: BridgeQuery, options?: QueryOptions) => Promise<BridgePage>>()
vi.mock('@/lib/mls/bridge-client', () => ({
  queryProperties: (query: BridgeQuery, options?: QueryOptions) => queryProperties(query, options),
  BridgeUnavailableError: class BridgeUnavailableError extends Error {},
}))

// Fresh module (and fresh in-memory caches) for every test.
async function repository() {
  vi.resetModules()
  const { MlsPropertyRepository } = await import('@/lib/mls/mls-repository')
  return new MlsPropertyRepository()
}

beforeEach(() => {
  queryProperties.mockReset()
})

describe('MlsPropertyRepository.search', () => {
  it('maps results, keeps only displayable records and reports totals', async () => {
    queryProperties.mockResolvedValue({
      records: [resoRecord(), resoRecord({ StandardStatus: 'Pending' }), commercialRecord()],
      count: 3,
    })
    const result = await (await repository()).search({})
    expect(result.items).toHaveLength(2)
    expect(result.items.every((item) => item.source === 'mls')).toBe(true)
    expect(result.items.every((item) => item.media.length <= 1)).toBe(true)
    expect(result.total).toBe(3)
    expect(result.pageCount).toBe(1)
    expect(result.reachableTotal).toBeUndefined()
    expect(result.retrievedAt).toBeTruthy()

    const query = queryProperties.mock.calls[0][0]
    expect(query.top).toBe(9)
    expect(query.skip).toBe(0)
    expect(query.count).toBe(true)
    expect(query.select).not.toContain('PublicRemarks')
  })

  it('caps pagination at Bridge’s limit and reports the reachable total', async () => {
    queryProperties.mockResolvedValue({ records: [resoRecord()], count: 94_486 })
    const result = await (await repository()).search({ page: 5000 })
    expect(result.pageCount).toBe(1112)
    expect(result.page).toBe(1112)
    expect(result.reachableTotal).toBe(10_009)
    expect(queryProperties.mock.calls[0][0].skip).toBe(1111 * 9)
    expect(queryProperties.mock.calls[0][0].skip).toBeLessThanOrEqual(10_000)
  })

  it('serves the last page when a stale link points past the end', async () => {
    queryProperties
      .mockResolvedValueOnce({ records: [], count: 20 })
      .mockResolvedValueOnce({ records: [resoRecord()], count: 20 })
    const result = await (await repository()).search({ page: 7 })
    expect(result.page).toBe(3)
    expect(result.items).toHaveLength(1)
    expect(queryProperties).toHaveBeenCalledTimes(2)
    expect(queryProperties.mock.calls[1][0].skip).toBe(18)
  })

  it('makes no request when the filters cannot match', async () => {
    const result = await (await repository()).search({ location: 'nowhere' })
    expect(result.items).toEqual([])
    expect(queryProperties).not.toHaveBeenCalled()
  })

  it('caches identical searches', async () => {
    queryProperties.mockResolvedValue({ records: [resoRecord()], count: 1 })
    const repo = await repository()
    await repo.search({ category: 'residential' })
    await repo.search({ category: 'residential' })
    expect(queryProperties).toHaveBeenCalledTimes(1)
  })
})

describe('MlsPropertyRepository.getBySlug', () => {
  it('shares one request between concurrent callers (page, metadata)', async () => {
    const key = fakeKey(501)
    let resolve!: (page: BridgePage) => void
    queryProperties.mockReturnValue(new Promise((r) => (resolve = r)))
    const repo = await repository()
    const slug = buildListingSlug(key, '100 Example Ave Weston')
    const both = Promise.all([repo.getBySlug(slug), repo.getBySlug(slug)])
    resolve({ records: [resoRecord({ ListingKey: key, PublicRemarks: 'Synthetic.' })] })
    const [a, b] = await both
    expect(queryProperties).toHaveBeenCalledTimes(1)
    expect(a?.id).toBe(key)
    expect(b?.description).toEqual(['Synthetic.'])
    expect(queryProperties.mock.calls[0][0].select).toContain('PublicRemarks')
  })

  it('rejects malformed slugs without a request', async () => {
    const repo = await repository()
    expect(await repo.getBySlug('../../etc')).toBeNull()
    expect(await repo.getBySlug('miami-condo')).toBeNull()
    expect(queryProperties).not.toHaveBeenCalled()
  })

  it('returns null for a listing that is no longer displayable', async () => {
    queryProperties.mockResolvedValue({ records: [resoRecord({ ListingKey: fakeKey(502), StandardStatus: 'Closed' })] })
    expect(await (await repository()).getBySlug(fakeKey(502))).toBeNull()
  })
})

describe('MlsPropertyRepository.getByIds', () => {
  it('validates ids, caps the list and preserves order', async () => {
    const keys = Array.from({ length: 30 }, (_, i) => fakeKey(600 + i))
    queryProperties.mockResolvedValue({
      records: [resoRecord({ ListingKey: keys[1] }), resoRecord({ ListingKey: keys[0] })],
    })
    const result = await (await repository()).getByIds(['fx-101', 'drop table', ...keys])
    expect(result.map((p) => p.id)).toEqual([keys[0], keys[1]])
    const query = queryProperties.mock.calls[0][0]
    expect(query.top).toBe(24)
    expect(query.filter).not.toContain('fx-101')
    expect((query.filter.match(/'[a-f0-9]{32}'/g) ?? []).length).toBe(24)
  })

  it('makes no request when no id is valid', async () => {
    expect(await (await repository()).getByIds(['fx-101', 'nope'])).toEqual([])
    expect(queryProperties).not.toHaveBeenCalled()
  })
})

describe('request de-duplication and optional requests', () => {
  it('sends one Bridge request for concurrent identical searches, one per distinct page', async () => {
    let release: (page: BridgePage) => void = () => {}
    queryProperties.mockImplementation(() => new Promise((resolve) => (release = resolve)))
    const repo = await repository()
    const pending = Array.from({ length: 20 }, () => repo.search({ category: 'residential' }))
    release({ records: [resoRecord()], count: 1 })
    const results = await Promise.all(pending)
    expect(queryProperties).toHaveBeenCalledTimes(1)
    expect(new Set(results.map((result) => result.total))).toEqual(new Set([1]))

    queryProperties.mockResolvedValue({ records: [resoRecord()], count: 30 })
    await Promise.all([repo.search({ category: 'residential', page: 2 }), repo.search({ category: 'residential', page: 3 })])
    expect(queryProperties).toHaveBeenCalledTimes(3)
  })

  it('shares one detail request among concurrent views and does not cache failures', async () => {
    const key = fakeKey(900)
    queryProperties.mockRejectedValueOnce(new Error('upstream'))
    const repo = await repository()
    await expect(repo.getBySlug(key)).rejects.toThrow('upstream')
    queryProperties.mockResolvedValue({ records: [resoRecord({ ListingKey: key })] })
    const views = await Promise.all(Array.from({ length: 10 }, () => repo.getBySlug(key)))
    expect(views.every((view) => view?.id === key)).toBe(true)
    expect(queryProperties).toHaveBeenCalledTimes(2)
  })

  it('marks related-listing lookups as optional and the main lookups as essential', async () => {
    const key = fakeKey(901)
    queryProperties.mockResolvedValue({ records: [resoRecord({ ListingKey: key })], count: 1 })
    const repo = await repository()
    const property = await repo.getBySlug(key)
    await repo.getRelated(property!)
    await repo.search({})
    await repo.getByIds([fakeKey(902)])
    expect(queryProperties.mock.calls.map(([, options]) => options?.optional ?? false)).toEqual([false, true, false, false])
  })
})
