import { showSampleContent } from '@/lib/site-mode'

/**
 * Which listing source serves /listings.
 *
 *   LISTINGS_SOURCE=bridge    live MIAMI IDX data via Bridge Interactive
 *                             (requires the BRIDGE_* credentials)
 *   LISTINGS_SOURCE=fixtures  development fixtures — only ever honoured
 *                             when sample content is enabled
 *   unset                     fixtures in sample-content mode, otherwise none
 *
 * Live MLS data is never switched on just because credentials exist: it must
 * be requested explicitly. Fictional fixtures are never served on the public
 * site, whatever this variable says.
 *
 * Kept free of server-only imports so proxy.ts can use it.
 */
export type ListingSource = 'bridge' | 'fixtures' | 'none'

export function hasBridgeCredentials(): boolean {
  return Boolean(
    process.env.BRIDGE_SERVER_TOKEN && process.env.BRIDGE_DATASET_ID && process.env.BRIDGE_API_BASE_URL,
  )
}

export function resolveListingSource(): ListingSource {
  const requested = process.env.LISTINGS_SOURCE?.trim().toLowerCase()
  if (requested === 'bridge') return hasBridgeCredentials() ? 'bridge' : 'none'
  return showSampleContent ? 'fixtures' : 'none'
}

/**
 * Hosts allowed to display MLS data. The MIAMI license (Schedule B) authorizes
 * only the declared website domain and disclosed subdomains, so MLS data is
 * withheld on any other host (temporary hosting URLs, staging, preview
 * deployments, IP addresses).
 *
 * Production (`next build` / `next start`):
 *   MLS_ALLOWED_HOSTS=wirealty.us                    default
 *   MLS_ALLOWED_HOSTS=wirealty.us,www.wirealty.us    only if "www" is disclosed in Schedule B
 * Matched on host name; the port is ignored.
 *
 * Development (`next dev`): only the local dev server, matched exactly
 * including the port — `localhost:3000` and `127.0.0.1:3000`. A LAN address,
 * tunnel or any other host never receives MLS data, and these local hosts are
 * never accepted by a production build.
 */
const DEV_HOSTS = ['localhost:3000', '127.0.0.1:3000']

export function mlsAllowedHosts(): string[] {
  const configured = process.env.MLS_ALLOWED_HOSTS?.split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
  return configured?.length ? configured : ['wirealty.us']
}

/** True when the request's host may display MLS data. `host` may include a port. */
export function isMlsHostAllowed(host: string | null | undefined): boolean {
  if (!host) return false
  const value = host.trim().toLowerCase()
  if (process.env.NODE_ENV !== 'production') return DEV_HOSTS.includes(value)
  return mlsAllowedHosts().includes(value.replace(/:\d+$/, ''))
}

/**
 * Host of the incoming request, for the licensed-domain check.
 *
 * Uses the `Host` header by default. A client can send any X-Forwarded-Host,
 * so it is used only when MLS_HOST_HEADER=x-forwarded-host is set, after
 * confirming the hosting proxy overwrites it (MLS_INTEGRATION.md §7). If the
 * proxy passes an internal Host instead, MLS data stays hidden until then.
 */
export function requestHost(headers: Headers): string | null {
  if (process.env.MLS_HOST_HEADER?.trim().toLowerCase() === 'x-forwarded-host') {
    return headers.get('x-forwarded-host')?.split(',')[0]?.trim() || null
  }
  return headers.get('host')
}
