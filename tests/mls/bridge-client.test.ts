import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BridgeQuery } from '@/lib/mls/bridge-client'

// Synthetic credentials and bodies only. Markers let the tests prove that
// tokens and response bodies never reach the logs.
const TOKEN = 'synthetic-token-7f3a9c'
const BODY_MARKER = 'SYNTHETIC-BODY-MARKER'
const env = {
  BRIDGE_SERVER_TOKEN: TOKEN,
  BRIDGE_DATASET_ID: 'test',
  BRIDGE_API_BASE_URL: 'https://bridge.example.test/api',
}
const query: BridgeQuery = { filter: "ListingKey in ('x')", select: ['ListingKey'], top: 1 }
const T0 = Date.parse('2026-12-02T15:00:00Z')
const MINUTE = 60_000

const fetchMock = vi.fn<typeof fetch>()
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

async function client() {
  vi.resetModules()
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  return import('@/lib/mls/bridge-client')
}

const json = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const page = (headers: Record<string, string> = {}) => json({ value: [{ ListingKey: 'x' }], '@odata.count': 1 }, headers)
const iso = (ms: number) => new Date(ms).toISOString()

/** Expects a BridgeUnavailableError with the given reason. */
async function rejectsWith(promise: Promise<unknown>, reason: string) {
  await expect(promise).rejects.toMatchObject({ name: 'BridgeUnavailableError', reason })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  fetchMock.mockReset()
  warn.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  // Nothing logged may carry the token or a response body.
  for (const [message] of warn.mock.calls) {
    expect(String(message)).not.toContain(TOKEN)
    expect(String(message)).not.toContain(BODY_MARKER)
  }
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('parseRetryAfter', () => {
  it('reads delta-seconds and HTTP-dates', async () => {
    const { parseRetryAfter } = await client()
    expect(parseRetryAfter('3600', T0)).toBe(T0 + 3_600_000)
    expect(parseRetryAfter('Wed, 02 Dec 2026 15:10:00 GMT', T0)).toBe(T0 + 10 * MINUTE)
    expect(parseRetryAfter('soon', T0)).toBeUndefined()
    expect(parseRetryAfter(null, T0)).toBeUndefined()
  })
})

describe('quotaSignal (Bridge rate-limit headers)', () => {
  const signal = async (status: number, headers: Record<string, string>) =>
    (await client()).quotaSignal(status, new Headers(headers), T0)

  it('ignores healthy quota and malformed values', async () => {
    expect(await signal(200, { 'application-ratelimit-remaining': '4875', 'burst-ratelimit-remaining': '333' })).toEqual({ all: 0, optional: 0 })
    expect(await signal(200, { 'application-ratelimit-remaining': 'abc' })).toEqual({ all: 0, optional: 0 })
  })

  it('stops optional requests first, then everything, until the hourly reset', async () => {
    const reset = iso(T0 + 20 * MINUTE)
    expect(await signal(200, { 'application-ratelimit-remaining': '500', 'application-ratelimit-reset': reset })).toEqual({
      all: 0,
      optional: T0 + 20 * MINUTE,
    })
    expect(await signal(200, { 'application-ratelimit-remaining': '100', 'application-ratelimit-reset': reset })).toEqual({
      all: T0 + 20 * MINUTE,
      optional: T0 + 20 * MINUTE,
    })
  })

  it('pauses until the burst reset when the burst window is nearly spent', async () => {
    const s = await signal(200, { 'burst-ratelimit-remaining': '3', 'burst-ratelimit-reset': iso(T0 + 40_000) })
    expect(s.all).toBe(T0 + 40_000)
  })

  it('honors Retry-After on a 429, capped at one hour', async () => {
    expect((await signal(429, { 'retry-after': '3600' })).all).toBe(T0 + 3_600_000)
    expect((await signal(429, { 'retry-after': '86400' })).all).toBe(T0 + 3_600_000)
    expect((await signal(429, { 'retry-after': 'Wed, 02 Dec 2026 15:02:00 GMT' })).all).toBe(T0 + 2 * MINUTE)
  })

  it('falls back to an exhausted bucket reset, then to a 60s cool-down', async () => {
    const reset = iso(T0 + 30 * MINUTE)
    expect((await signal(429, { 'application-ratelimit-remaining': '0', 'application-ratelimit-reset': reset })).all).toBe(T0 + 30 * MINUTE)
    expect((await signal(429, {})).all).toBe(T0 + MINUTE)
  })

  it('never pauses for less than a few seconds when the reset is already past', async () => {
    const s = await signal(200, { 'application-ratelimit-remaining': '0', 'application-ratelimit-reset': iso(T0 - MINUTE) })
    expect(s.all).toBe(T0 + 5_000)
  })
})

describe('queryProperties — quota handling', () => {
  it('waits out a 429 with Retry-After: 3600 without calling Bridge', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValueOnce(json({}, { 'retry-after': '3600' }, 429))
    await rejectsWith(queryProperties(query), 'rate-limited')
    fetchMock.mockResolvedValue(page())

    vi.setSystemTime(T0 + 59 * MINUTE)
    await rejectsWith(queryProperties(query), 'rate-limited')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(T0 + 60 * MINUTE + 1)
    await expect(queryProperties(query)).resolves.toMatchObject({ count: 1 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('pauses everything when the hourly quota is nearly exhausted', async () => {
    const { queryProperties } = await client()
    const reset = iso(T0 + 25 * MINUTE)
    fetchMock.mockResolvedValueOnce(page({ 'application-ratelimit-remaining': '120', 'application-ratelimit-reset': reset }))
    // The response that reports low quota is still used.
    await expect(queryProperties(query)).resolves.toMatchObject({ count: 1 })
    fetchMock.mockResolvedValue(page())
    await rejectsWith(queryProperties(query), 'rate-limited')
    await rejectsWith(queryProperties(query, { optional: true }), 'rate-limited')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(T0 + 25 * MINUTE + 1)
    await expect(queryProperties(query)).resolves.toBeDefined()
  })

  it('skips only optional requests while quota is low', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValueOnce(
      page({ 'application-ratelimit-remaining': '450', 'application-ratelimit-reset': iso(T0 + 10 * MINUTE) }),
    )
    await queryProperties(query)
    fetchMock.mockResolvedValue(page())
    await rejectsWith(queryProperties(query, { optional: true }), 'budget')
    await expect(queryProperties(query)).resolves.toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('pauses for burst exhaustion until the burst reset only', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValueOnce(page({ 'burst-ratelimit-remaining': '2', 'burst-ratelimit-reset': iso(T0 + 30_000) }))
    await queryProperties(query)
    fetchMock.mockResolvedValue(page())
    await rejectsWith(queryProperties(query), 'rate-limited')
    vi.setSystemTime(T0 + 31_000)
    await expect(queryProperties(query)).resolves.toBeDefined()
  })

  it('keeps each process within 100 requests a minute and 2,000 an hour', async () => {
    const { queryProperties } = await client()
    fetchMock.mockImplementation(async () => page())
    for (let i = 0; i < 100; i++) await queryProperties(query)
    await rejectsWith(queryProperties(query), 'budget')
    expect(fetchMock).toHaveBeenCalledTimes(100)

    // Spread across the hour: optional requests stop with 500 left, essential ones at 2,000.
    for (let minute = 1; minute < 15; minute++) {
      vi.setSystemTime(T0 + minute * MINUTE)
      for (let i = 0; i < 100; i++) await queryProperties(query)
    }
    // 1,500 used, 500 left: optional still allowed once, then held back.
    vi.setSystemTime(T0 + 15 * MINUTE)
    await queryProperties(query, { optional: true })
    await rejectsWith(queryProperties(query, { optional: true }), 'budget')
    for (let i = 0; i < 99; i++) await queryProperties(query)
    for (let minute = 16; minute < 20; minute++) {
      vi.setSystemTime(T0 + minute * MINUTE)
      for (let i = 0; i < 100; i++) await queryProperties(query)
    }
    expect(fetchMock).toHaveBeenCalledTimes(2_000)
    vi.setSystemTime(T0 + 21 * MINUTE)
    await rejectsWith(queryProperties(query), 'budget')
    expect(fetchMock).toHaveBeenCalledTimes(2_000)
  })
})

describe('queryProperties — upstream failures', () => {
  const failingBody = (error: Error) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`{"value":[{"PublicRemarks":"${BODY_MARKER}`))
          controller.error(error)
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )

  it('treats invalid JSON as unavailable without logging the body', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValue(new Response(`<html>${BODY_MARKER}</html>`, { status: 200 }))
    await rejectsWith(queryProperties(query), 'upstream')
    expect(warn).toHaveBeenCalledWith('[bridge] Property response failed: invalid JSON')
  })

  it('treats an interrupted body as unavailable', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValue(failingBody(new TypeError('terminated')))
    await rejectsWith(queryProperties(query), 'upstream')
  })

  it('reports a timeout while reading the body as a timeout', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValue(failingBody(new DOMException('The operation timed out.', 'TimeoutError')))
    await rejectsWith(queryProperties(query), 'timeout')
  })

  it('reports request timeouts and network errors', async () => {
    const { queryProperties } = await client()
    fetchMock.mockRejectedValueOnce(new DOMException('The operation timed out.', 'TimeoutError'))
    await rejectsWith(queryProperties(query), 'timeout')
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    await rejectsWith(queryProperties(query), 'upstream')
  })

  it('rejects unexpected shapes and drops non-record entries', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValueOnce(json({ error: BODY_MARKER }))
    await rejectsWith(queryProperties(query), 'upstream')
    fetchMock.mockResolvedValueOnce(json([BODY_MARKER]))
    await rejectsWith(queryProperties(query), 'upstream')
    fetchMock.mockResolvedValueOnce(json({ value: [{ ListingKey: 'x' }, 'junk', null, [1]] }))
    await expect(queryProperties(query)).resolves.toEqual({ records: [{ ListingKey: 'x' }], count: undefined })
  })

  it('does not read or log error bodies', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValue(json({ message: BODY_MARKER }, {}, 500))
    await rejectsWith(queryProperties(query), 'upstream')
    expect(warn).toHaveBeenCalledWith('[bridge] Property request returned HTTP 500')
  })

  it('sends the token only to the configured Bridge URL, as a header', async () => {
    const { queryProperties } = await client()
    fetchMock.mockResolvedValue(page())
    await queryProperties(query)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url).startsWith('https://bridge.example.test/api/test/Property?')).toBe(true)
    expect(String(url)).not.toContain(TOKEN)
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${TOKEN}`)
  })
})
