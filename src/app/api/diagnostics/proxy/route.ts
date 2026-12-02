import { createHash, timingSafeEqual } from 'node:crypto'
import { isMlsHostAllowed, mlsAllowedHosts } from '@/lib/properties/listing-source'
import { normalizeIp } from '@/lib/security/rate-limit'

/**
 * GET /api/diagnostics/proxy — one-off check of how the hosting proxy
 * forwards visitor addresses and host names (MLS_INTEGRATION.md §7).
 *
 * Off unless PROXY_DIAGNOSTICS_KEY is set, and then answers only requests
 * carrying that key in `x-diagnostics-key`; otherwise a plain 404. The
 * response holds booleans and counts — never an address or header value —
 * and compares headers against probe values the tester sends:
 *
 *   x-forwarded-for / x-real-ip   203.0.113.77 (a documentation-only address)
 *   x-forwarded-host              probe.invalid
 *   x-diagnostics-expect-ip       optional: the tester's own public IP
 *
 * Remove PROXY_DIAGNOSTICS_KEY once the check is done.
 */

const PROBE_IP = '203.0.113.77'
const PROBE_HOST = 'probe.invalid'

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}

function keyMatches(given: string | null): boolean {
  const expected = process.env.PROXY_DIAGNOSTICS_KEY?.trim()
  if (!expected || expected.length < 24 || !given) return false
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(given), digest(expected))
}

export async function GET(request: Request): Promise<Response> {
  if (!keyMatches(request.headers.get('x-diagnostics-key'))) return json({ error: 'not_found' }, 404)

  const h = request.headers
  const expected = normalizeIp(h.get('x-diagnostics-expect-ip'))
  const matches = (value: string | null | undefined) => {
    const ip = normalizeIp(value)
    return { isIp: ip !== null, isProbe: ip === PROBE_IP, isExpected: expected !== null && ip === expected }
  }
  const forwarded = (h.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  const forwardedHost = h.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase() ?? null
  const host = h.get('host')?.trim().toLowerCase() ?? null
  const licensed = (value: string | null) =>
    value !== null && mlsAllowedHosts().includes(value.replace(/:\d+$/, ''))

  return json({
    forwardedFor: {
      present: forwarded.length > 0,
      entries: forwarded.length,
      first: forwarded.length ? matches(forwarded[0]) : null,
      last: forwarded.length ? matches(forwarded.at(-1)) : null,
    },
    realIp: h.has('x-real-ip') ? matches(h.get('x-real-ip')) : null,
    otherAddressHeaders: ['cf-connecting-ip', 'true-client-ip', 'x-client-ip', 'forwarded'].filter((name) => h.has(name)),
    host: {
      hostIsLicensed: licensed(host),
      hostIsProbe: host === PROBE_HOST,
      forwardedHostPresent: forwardedHost !== null,
      forwardedHostIsProbe: forwardedHost === PROBE_HOST,
      forwardedHostIsLicensed: licensed(forwardedHost),
    },
    configured: {
      clientIpHeader: process.env.CLIENT_IP_HEADER?.trim().toLowerCase() || null,
      trustedProxyCount: Number(process.env.TRUSTED_PROXY_COUNT) || 1,
      mlsHostHeader: process.env.MLS_HOST_HEADER?.trim().toLowerCase() || 'host',
      mlsHostAllowedNow: isMlsHostAllowed(
        process.env.MLS_HOST_HEADER?.trim().toLowerCase() === 'x-forwarded-host' ? forwardedHost : host,
      ),
    },
  })
}
