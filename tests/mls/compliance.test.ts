import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BridgePage, BridgeQuery } from '@/lib/mls/bridge-client'
import { copyrightStatements, mlsCompliance } from '@/content/mls-compliance'

describe('MLS notice wording (Data License Schedules A and C)', () => {
  it('uses the Schedule A §9 courtesy statement', () => {
    expect(mlsCompliance.courtesyPrefix).toBe('This listing is courtesy of')
  })

  it('uses the Schedule C §2 accuracy notice', () => {
    expect(mlsCompliance.accuracyNotice).toBe(
      'Listing information is deemed reliable but is not guaranteed accurate by MIAMI REALTORS®.',
    )
  })

  it('keeps both schedule copyright statements verbatim and unconfirmed', () => {
    expect(copyrightStatements.scheduleA(2026)).toMatch(/^Copyright Southeast Florida Multiple Listing Service © 2026\./)
    expect(copyrightStatements.scheduleA(2026)).toContain(
      'is a violation of the terms of use, and may violate federal and state law.',
    )
    expect(copyrightStatements.scheduleC(2026)).toMatch(/^Copyright Southeast Florida MLS a\/k\/a SEFMLS © 2026\./)
    expect(copyrightStatements.scheduleC(2026)).toContain('and may be a violation of federal and state law.')
    expect(mlsCompliance.confirmed).toBe(false)
  })
})

describe('licensed-domain guard (Schedule B)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function allowed(host: string | null, env: Record<string, string> = {}) {
    vi.resetModules()
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
    const { isMlsHostAllowed } = await import('@/lib/properties/listing-source')
    return isMlsHostAllowed(host)
  }

  it('allows only the declared domain in production by default', async () => {
    const prod = { NODE_ENV: 'production', MLS_ALLOWED_HOSTS: '' }
    expect(await allowed('wirealty.us', prod)).toBe(true)
    expect(await allowed('wirealty.us:443', prod)).toBe(true)
    expect(await allowed('www.wirealty.us', prod)).toBe(false)
    expect(await allowed('preview-abc.hostingersite.com', prod)).toBe(false)
    expect(await allowed('localhost:3000', prod)).toBe(false)
    expect(await allowed(null, prod)).toBe(false)
  })

  it('honors an explicit host list in production', async () => {
    expect(
      await allowed('www.wirealty.us', { NODE_ENV: 'production', MLS_ALLOWED_HOSTS: 'wirealty.us, www.wirealty.us' }),
    ).toBe(true)
  })

  it('allows only the local dev server, port included, in development', async () => {
    const dev = { NODE_ENV: 'development', MLS_ALLOWED_HOSTS: '' }
    expect(await allowed('localhost:3000', dev)).toBe(true)
    expect(await allowed('127.0.0.1:3000', dev)).toBe(true)
    expect(await allowed('localhost:3001', dev)).toBe(false)
    expect(await allowed('localhost', dev)).toBe(false)
    expect(await allowed('192.168.1.69:3000', dev)).toBe(false)
    expect(await allowed('abc.ngrok-free.app', dev)).toBe(false)
    expect(await allowed('wirealty.us', dev)).toBe(false)
  })
})

describe('listingExists (proxy 404 check)', () => {
  const queryProperties = vi.fn<(query: BridgeQuery) => Promise<BridgePage>>()

  beforeEach(() => {
    vi.resetModules()
    queryProperties.mockReset()
    vi.doMock('@/lib/mls/bridge-client', () => ({ queryProperties: (q: BridgeQuery) => queryProperties(q) }))
  })

  afterEach(() => {
    vi.doUnmock('@/lib/mls/bridge-client')
  })

  const key = 'c'.repeat(32)

  it('asks for the key only, under the IDX guard, and remembers the answer', async () => {
    queryProperties.mockResolvedValue({ records: [{ ListingKey: key }] })
    const { listingExists } = await import('@/lib/mls/listing-exists')
    expect(await listingExists(key, 'v1')).toBe('exists')
    expect(await listingExists(key, 'v2')).toBe('exists')
    expect(queryProperties).toHaveBeenCalledTimes(1)
    const query = queryProperties.mock.calls[0][0]
    expect(query.select).toEqual(['ListingKey'])
    expect(query.top).toBe(1)
    expect(query.filter).toContain('IDXParticipationYN eq true')
    expect(query.filter).toContain("StandardStatus in ('Active')")
  })

  it('reports a missing listing', async () => {
    queryProperties.mockResolvedValue({ records: [] })
    const { listingExists } = await import('@/lib/mls/listing-exists')
    expect(await listingExists(key, 'v1')).toBe('missing')
  })

  it('fails open when Bridge is unavailable', async () => {
    queryProperties.mockRejectedValue(new Error('timeout'))
    const { listingExists } = await import('@/lib/mls/listing-exists')
    expect(await listingExists(key, 'v1')).toBe('unknown')
  })

  it('stops one visitor from driving lookups', async () => {
    queryProperties.mockResolvedValue({ records: [] })
    const { listingExists } = await import('@/lib/mls/listing-exists')
    const results: string[] = []
    for (let i = 0; i < 125; i++) results.push(await listingExists(i.toString(16).padStart(32, '0'), 'same-visitor'))
    expect(results.filter((r) => r === 'unknown')).toHaveLength(5)
    expect(queryProperties).toHaveBeenCalledTimes(120)
  })
})
