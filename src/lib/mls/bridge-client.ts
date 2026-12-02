import 'server-only'
import { RateLimiter } from '@/lib/security/rate-limit'
import type { ResoRecord } from './map-property'

/**
 * Bridge Interactive RESO Web API client (server only).
 *
 * - Credentials come from environment variables and never leave the server.
 * - Read-only: only the Property resource is queried, with explicit field lists.
 * - Each request — including reading the response body — has a timeout.
 * - Two layers of rate control keep usage under the account limits (5,000 per
 *   hour, 334 per burst window):
 *   1. A per-process budget. proxy.ts and page rendering each load their own
 *      copy of this module, so each gets half of a conservative total.
 *   2. Bridge's own quota headers (Application-/Burst-RateLimit-*), which
 *      count every request made with the token. Low quota first stops optional
 *      requests, then pauses all requests until Bridge's reset time; a 429
 *      honours Retry-After. Each process reacts to the headers it receives, so
 *      this narrows — but does not remove — the gap between processes.
 * - Logs record the status and reason only — never tokens, queries or bodies.
 */

export interface BridgeConfig {
  token: string
  dataset: string
  baseUrl: string
}

export function readBridgeConfig(): BridgeConfig | null {
  const token = process.env.BRIDGE_SERVER_TOKEN?.trim()
  const dataset = process.env.BRIDGE_DATASET_ID?.trim()
  const baseUrl = process.env.BRIDGE_API_BASE_URL?.trim().replace(/\/+$/, '')
  if (!token || !dataset || !baseUrl) return null
  if (!/^[a-z0-9_-]+$/i.test(dataset)) return null
  // HTTPS only — plain HTTP is accepted solely for a local test double.
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(`${baseUrl}/`)
  if (!baseUrl.startsWith('https://') && !local) return null
  return { token, dataset, baseUrl }
}

/** Raised when Bridge cannot be used right now (limits, timeouts, outages). */
export class BridgeUnavailableError extends Error {
  constructor(readonly reason: 'rate-limited' | 'budget' | 'timeout' | 'upstream' | 'not-configured') {
    super(`Bridge unavailable: ${reason}`)
    this.name = 'BridgeUnavailableError'
  }
}

export interface BridgeQuery {
  filter: string
  select: readonly string[]
  orderby?: string
  top: number
  skip?: number
  count?: boolean
}

export interface BridgePage {
  records: ResoRecord[]
  count?: number
}

export interface QueryOptions {
  /**
   * Optional requests (related listings, the proxy's 404 pre-check) are the
   * first to stop when quota runs low; callers must cope without them.
   */
  optional?: boolean
}

const TIMEOUT_MS = 8_000
const DEFAULT_COOLDOWN_MS = 60_000
const MIN_PAUSE_MS = 5_000
const MAX_PAUSE_MS = 60 * 60_000

// Per-process budget. proxy.ts and page rendering each hold one, so together
// they stay at or below 200/minute (burst limit 334) and 4,000/hour (5,000).
const perMinute = new RateLimiter(100, 60_000)
const perHour = new RateLimiter(2_000, 60 * 60_000)
// Optional requests stop while this process has fewer than this many left this hour.
const OPTIONAL_LOCAL_RESERVE = 500

/**
 * Bridge quota buckets. At or below `pauseAt` remaining, every request waits
 * for the bucket's reset; at or below `optionalPauseAt`, optional ones do.
 */
const QUOTA_BUCKETS = [
  { header: 'application', pauseAt: 150, optionalPauseAt: 600 },
  { header: 'burst', pauseAt: 20, optionalPauseAt: 60 },
] as const

const pause = { all: 0, optional: 0 }

/** Retry-After as an absolute time: delta-seconds or an HTTP-date. */
export function parseRetryAfter(value: string | null, now: number): number | undefined {
  const text = value?.trim()
  if (!text) return undefined
  if (/^\d+$/.test(text)) return now + Number(text) * 1000
  const date = Date.parse(text)
  return Number.isNaN(date) ? undefined : date
}

/** Rate-limit reset as an absolute time. Bridge sends ISO timestamps; epoch or delta seconds are accepted too. */
function parseReset(value: string | null, now: number): number | undefined {
  const text = value?.trim()
  if (!text) return undefined
  if (/^\d+$/.test(text)) {
    const seconds = Number(text)
    return seconds > 1e9 ? seconds * 1000 : now + seconds * 1000
  }
  const date = Date.parse(text)
  return Number.isNaN(date) ? undefined : date
}

export interface QuotaSignal {
  /** Pause every request until this time (0 = no pause). */
  all: number
  /** Pause optional requests until this time (0 = no pause). */
  optional: number
}

/** How long to hold back, from one Bridge response's status and quota headers. */
export function quotaSignal(status: number, headers: Headers, now: number): QuotaSignal {
  const signal: QuotaSignal = { all: 0, optional: 0 }
  // A pause lasts at least a few seconds (clock skew, a reset already past) and at most an hour.
  const until = (time: number | undefined) =>
    Math.min(Math.max(time ?? now + DEFAULT_COOLDOWN_MS, now + MIN_PAUSE_MS), now + MAX_PAUSE_MS)

  for (const bucket of QUOTA_BUCKETS) {
    const raw = headers.get(`${bucket.header}-ratelimit-remaining`)?.trim()
    if (!raw || !/^\d+$/.test(raw)) continue
    const remaining = Number(raw)
    if (remaining > bucket.optionalPauseAt) continue
    const reset = until(parseReset(headers.get(`${bucket.header}-ratelimit-reset`), now))
    if (remaining <= bucket.pauseAt) signal.all = Math.max(signal.all, reset)
    else signal.optional = Math.max(signal.optional, reset)
  }

  if (status === 429) {
    const retryAfter = parseRetryAfter(headers.get('retry-after'), now)
    // Without Retry-After, wait for an exhausted bucket's reset, or the default cool-down.
    signal.all = Math.max(signal.all, retryAfter === undefined && signal.all ? signal.all : until(retryAfter))
  }
  signal.optional = Math.max(signal.optional, signal.all)
  return signal
}

function applyQuotaSignal(signal: QuotaSignal, now: number): void {
  if (signal.all > pause.all) {
    if (signal.all - Math.max(pause.all, now) >= 1000) {
      console.warn(`[bridge] Quota low or rate-limited; pausing requests for ${Math.ceil((signal.all - now) / 1000)}s`)
    }
    pause.all = signal.all
  }
  if (signal.optional > pause.optional) {
    if (signal.optional > signal.all && signal.optional - Math.max(pause.optional, now) >= 1000) {
      console.warn(`[bridge] Quota low; pausing optional requests for ${Math.ceil((signal.optional - now) / 1000)}s`)
    }
    pause.optional = signal.optional
  }
}

const enc = (value: string) => encodeURIComponent(value)

export function buildPropertyUrl(config: BridgeConfig, query: BridgeQuery): string {
  const params = [
    `$filter=${enc(query.filter)}`,
    `$select=${enc(query.select.join(','))}`,
    `$top=${Math.max(1, Math.min(200, Math.floor(query.top)))}`,
  ]
  if (query.orderby) params.push(`$orderby=${enc(query.orderby)}`)
  if (query.skip) params.push(`$skip=${Math.max(0, Math.min(10_000, Math.floor(query.skip)))}`)
  if (query.count) params.push('$count=true')
  return `${config.baseUrl}/${enc(config.dataset)}/Property?${params.join('&')}`
}

/** Maps a fetch or body-read failure to a content-free BridgeUnavailableError. */
function failure(error: unknown, phase: 'request' | 'response'): BridgeUnavailableError {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  const timedOut = name === 'TimeoutError' || name === 'AbortError'
  const kind = timedOut ? 'timeout' : name === 'SyntaxError' ? 'invalid JSON' : 'network error'
  // Only the category is logged: error messages can quote the response body.
  console.warn(`[bridge] Property ${phase} failed: ${kind}`)
  return new BridgeUnavailableError(timedOut ? 'timeout' : 'upstream')
}

const isRecord = (value: unknown): value is ResoRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export async function queryProperties(query: BridgeQuery, options: QueryOptions = {}): Promise<BridgePage> {
  const config = readBridgeConfig()
  if (!config) throw new BridgeUnavailableError('not-configured')
  const now = Date.now()
  if (now < pause.all) throw new BridgeUnavailableError('rate-limited')
  if (options.optional && (now < pause.optional || perHour.available('bridge') < OPTIONAL_LOCAL_RESERVE)) {
    throw new BridgeUnavailableError('budget')
  }
  if (!perMinute.take('bridge') || !perHour.take('bridge')) throw new BridgeUnavailableError('budget')

  // One timeout covers both the request and reading the body.
  let response: Response
  try {
    response = await fetch(buildPropertyUrl(config, query), {
      headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (error) {
    throw failure(error, 'request')
  }

  applyQuotaSignal(quotaSignal(response.status, response.headers, Date.now()), Date.now())

  if (!response.ok) {
    // Error bodies are discarded unread: they may echo query content.
    response.body?.cancel().catch(() => {})
    if (response.status === 429) throw new BridgeUnavailableError('rate-limited')
    console.warn(`[bridge] Property request returned HTTP ${response.status}`)
    throw new BridgeUnavailableError('upstream')
  }

  let body: unknown
  try {
    body = JSON.parse(await response.text())
  } catch (error) {
    throw failure(error, 'response')
  }

  const value = isRecord(body) ? body.value : undefined
  if (!isRecord(body) || !Array.isArray(value)) {
    console.warn('[bridge] Property response had an unexpected shape')
    throw new BridgeUnavailableError('upstream')
  }
  const count = typeof body['@odata.count'] === 'number' ? body['@odata.count'] : undefined
  return { records: value.filter(isRecord), count }
}
