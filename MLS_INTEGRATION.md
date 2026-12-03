# MLS Integration — MIAMI IDX via Bridge Interactive

The listings experience runs on live MIAMI REALTORS® (Southeast Florida MLS, "SEFMLS") data from the **Bridge Interactive RESO Web API**, using the brokerage's approved **standard IDX** feed. The integration is implemented, reviewed against the license schedules and tested locally. It is **not enabled on the public website**; the external approvals in §9 come first.

| | |
|---|---|
| Provider | Bridge Interactive, RESO Web API (OData v4) |
| Dataset | `miamire` |
| Feed | Standard IDX (not IDX Plus) |
| Base URL | `https://api.bridgedataoutput.com/api/v2/OData` |
| Auth | Server token, `Authorization: Bearer …` (server only) |
| Mode | On-demand queries, short in-memory caching — no replication, bulk download or stored copies |
| License basis | MIAMI REALTORS® Data License Agreement (updated May 14, 2024), Schedules A–C, as supplied; MIAMI MLS Rules §30 (updated Aug 21, 2025) |

---

## 1. Turning it on

Live MLS data is shown **only** when `LISTINGS_SOURCE=bridge` is set, all three Bridge variables are present, **and** the request arrives on a licensed host. Credentials alone never activate it.

| `LISTINGS_SOURCE` | Development (`next dev`) | Public production build |
|---|---|---|
| unset | Fixtures (fictional samples) | None ("search is being connected") |
| `fixtures` | Fixtures | None (fixtures are never shown publicly) |
| `bridge` | Live MIAMI IDX | Live MIAMI IDX, on licensed hosts only |

**Production is switched on.** The committed `.env.production` sets `LISTINGS_SOURCE=bridge`. It contains nothing secret and is loaded by `next build` / `next start`, never by `next dev`. Live data appears once the Bridge credentials are set in Hostinger's panel. To switch it off without a deploy, set `LISTINGS_SOURCE=off` in the panel and restart; panel values override the file.

Production environment (set in Hostinger's panel; never put the token in source control). These are read at **runtime**: changing them needs a restart, not a rebuild.

```
# LISTINGS_SOURCE=bridge comes from .env.production
BRIDGE_SERVER_TOKEN=<server token>
BRIDGE_DATASET_ID=miamire
BRIDGE_API_BASE_URL=https://api.bridgedataoutput.com/api/v2/OData
MLS_ALLOWED_HOSTS=wirealty.us            # add www.wirealty.us only if it is disclosed in Schedule B
# Set only after the §7 proxy verification:
# CLIENT_IP_HEADER=x-forwarded-for       # or x-real-ip; TRUSTED_PROXY_COUNT=1
# MLS_HOST_HEADER=x-forwarded-host       # only if Host is not wirealty.us and the proxy overwrites X-Forwarded-Host
```

`MLS_ALLOWED_HOSTS` defaults to `wirealty.us`. On any other host (Hostinger temporary URLs, staging, `www` unless added, raw IPs) the site behaves as if no MLS source were configured. Production matches the host name only; `localhost` is never accepted by a production build.

### Local development with live data

Put the opt-in in `.env.development.local` (git-ignored; read by `next dev` only, never by `next build` / `next start`), and keep the three `BRIDGE_*` values in `.env.local`:

```
# .env.development.local
LISTINGS_SOURCE=bridge
NEXT_PUBLIC_SHOW_SAMPLE_CONTENT=false
```

Run `npx next dev -p 3000 -H 127.0.0.1` and open http://localhost:3000/listings. In development MLS data is served only to `localhost:3000` and `127.0.0.1:3000`, matched exactly including the port; a LAN address, another port or a tunnel host gets the "search is being connected" state. Binding to `127.0.0.1` also keeps the dev server off the local network. Do not expose it publicly.

## 2. Architecture

```text
/listings, /listings/[slug], /api/properties, /listings/saved
        │  depend only on PropertyRepository
        ▼
getPropertyRepository()            src/lib/properties/repository.ts
  ├─ MlsPropertyRepository         src/lib/mls/mls-repository.ts      (LISTINGS_SOURCE=bridge)
  ├─ FixturePropertyRepository     development fixtures               (sample-content mode)
  └─ EmptyPropertyRepository       "being connected" state            (otherwise)

proxy.ts ── listingExists()        src/lib/mls/listing-exists.ts      (real 404s, key-only lookup)
```

| File | Role |
|---|---|
| `src/lib/properties/listing-source.ts` | Source selection and the licensed-host guard (no server-only imports) |
| `src/lib/mls/bridge-client.ts` | Server-only HTTP client: auth, timeout, request budget, 429 cool-down |
| `src/lib/mls/query.ts` | OData `$filter`/`$orderby` builder, field allow-lists, IDX guard |
| `src/lib/mls/type-map.ts` | MIAMI type/subtype → site types (extensible; disabled rows for future categories) |
| `src/lib/mls/map-property.ts` | RESO record → normalized `Property`; display restrictions enforced here |
| `src/lib/mls/slug.ts` | Listing URLs (`readable-part-<ListingKey>`) |
| `src/lib/mls/mls-repository.ts` | Search, detail, favorites, related listings; caching; paging cap |
| `src/lib/mls/listing-exists.ts` | Key-only existence check used by `proxy.ts` |
| `src/lib/properties/load-listing.ts` | One rate-limited, de-duplicated lookup per detail request (page + metadata) |
| `src/content/mls-compliance.ts` | All MLS notice wording |
| `src/components/listings/mls-notices.tsx` | Attribution and notices on cards, detail, search and saved pages |

MLS inventory, **featured opportunities** (`src/content/featured-properties.ts`, curated) and **portfolio transactions** (`src/content/portfolio.ts`, historical) remain separate content types.

## 3. Feed facts (verified December 2026 — schema and aggregate counts only)

- Resources: Property (536 fields), Media, Member, Office, OpenHouse, PropertyRooms, PropertyUnitTypes, Lookup. ~1.46M records; ~94.5k Active.
- **Bridge limits:** `$top` ≤ 200, `$skip` ≤ 10,000; 5,000 requests/hour, 334 per burst window. No `geo.distance`, no field-to-field comparison in `$filter`.
- Pre-filtered feed: no active record failed IDX-participation, internet-display or MLS-only checks. ~1.5k active listings withhold their address.
- `MIAMIRE_AttributionContact` (the contact the listing broker selected) is present on ~4.9k active listings.
- Photos are inline on Property (JPEG; hosts `dvvjkgh94f2v6.cloudfront.net`, `cdn.rets.ly`); no dimensions supplied.
- **Commercial pricing:** "Commercial Sale" is a record class, not a statement that a property is for sale:

| Active "Commercial Sale" records | Count | Sampled figures below $25k (lease-sized) |
|---|---|---|
| No sale/lease flag | 3,336 | 357 of 600 |
| Flagged for sale only | 329 | 13 of 329 |
| Flagged for lease only | 372 | 342 of 372 |
| Flagged for both | 74 | own record is the sale listing: 0 of 6; is the lease listing: 5 of 6; neither: 25 of 62 |

## 4. Mapping

### Types (`type-map.ts`)

| MIAMI PropertyType | Subtypes | Site category / type | Sale vs lease |
|---|---|---|---|
| Residential | Single Family Residence | residential / single-family | sale |
| Residential | Condominium, Stock Cooperative | residential / condo | sale |
| Residential | Townhouse, Villa | residential / townhouse | sale |
| Residential | Apartment, Efficiency | residential / apartment | sale |
| Residential Lease | (same as above) | residential / (same) | rent |
| Residential Income | Duplex, Triplex, Quadruplex, Multi Family | commercial / multifamily | sale |
| Commercial Sale | Multi Family, Income/MultiFamily | commercial / multifamily | MIAMI flags |
| Commercial Sale | Office | commercial / office | MIAMI flags |
| Commercial Sale | Retail, Restaurant/Entertainment | commercial / retail | MIAMI flags |
| Commercial Sale | Industrial, Flex Space | commercial / industrial | MIAMI flags |
| Commercial Sale | Mixed Use | commercial / mixed-use | MIAMI flags |

"MIAMI flags" means `MIAMIRE_ForSaleYN` / `MIAMIRE_ForLeaseYN`, kept independently in `Property.availability`. A record with neither flag is shown as **"Available"** — the site does not claim sale or lease. MIAMI has no warehouse subtype; the *Warehouse* filter searches Industrial and Flex Space.

**Not published yet (`enabled: false` rows):** Commercial Land, Business Opportunity, Land/Boat Docks, Hotel/Motel, Special Purpose, generic "Commercial", Mobile Home, Dockominium, Timeshare.

### Prices — never inferred from the size of a figure

| Case | Shown |
|---|---|
| Residential sale, Residential Income | `ListPrice` |
| Residential rent | `ListPrice`, with "/ mo", "/ wk" or "/ yr" **only** when `LeaseAmountFrequency` states it |
| Commercial, flagged **for sale only** | `ListPrice` as listed by the broker |
| Commercial, flagged **for sale and lease**, and this record's own MLS number is `MIAMIRE_ForSaleMLSNumber` | `ListPrice` labeled **"sale price"** |
| Commercial, flagged **for lease only** | **"Contact for lease rate"** |
| Commercial, any other dual listing, or **no flag** | **"Contact for pricing"** |

Hidden figures are not stored on the normalized record. **Price filters and price sorting** include only listings whose price is published (residential, income property, commercial flagged for sale only); Bridge cannot compare two fields, so dual listings showing a sale price are not included in price filters.

### Other fields

Address, unit, city, county, ZIP, coordinates, beds, baths, living area, building area, lot size, year built, units, monthly HOA (only when stated as monthly), zoning and `PublicRemarks` (detail only), photos (sorted by `Order`), `OnMarketDate`, `ListOfficeName`, `ListOfficePhone`, `ListAgentFullName`, `MIAMIRE_AttributionContact`, `ModificationTimestamp`. Remarks are shown verbatim; no summaries or highlights are generated from MLS content.

## 5. Display requirements and how they are met

| Requirement | Source | Implementation |
|---|---|---|
| Courtesy statement | Sched. A §9 | "**This listing is courtesy of** [firm]" on every card, map row and detail page; detail adds the listing agent, firm phone and the broker-selected attribution contact. Same type size as the listing data (cards 14 px like the address; detail 16 px like the facts), dark text, next to the price. |
| Selected attribution fields | Sched. A §9 | `MIAMIRE_AttributionContact` shown (linked as phone or email) whenever present. |
| Accuracy notice | Sched. C §2 | "Listing information is deemed reliable but is not guaranteed accurate by MIAMI REALTORS®." |
| Copyright + disclaimer | Sched. A §10 / Sched. C §3 | **Wording differs between the schedules** — both kept verbatim in `mls-compliance.ts`; Schedule C's text is shown as an interim choice. See §9 and CONTENT_VERIFICATION §6a. |
| Watermarks, notices, metadata on photos | Sched. C §3 | Photos load straight from the MLS hosts (`unoptimized` — no resizing, recompression or stored copies), drawn whole (`object-contain`). No badges, buttons, counters, gradients or hover zoom sit on MLS photos: status and favorite controls are placed below the photo, the map-row number beside it, the gallery's "more photos" link and counter outside it, and lightbox buttons in side margins. |
| Address opt-out | Sched. A §3, Rules §30.6.3 | Unless `InternetAddressDisplayYN` is explicitly `true`, street, unit and coordinates are removed in the mapper: generic title ("Condo in Miami"), URL without street, no map pin, generic photo alt text, address not searchable. Verified absent from HTML, metadata, JSON-LD, API, console and logs (§8). |
| Withheld entire listings | Rules §30.6.3 | `InternetEntireListingDisplayYN ne false` in every query and re-checked per record. |
| Statuses | IDX approval | **Active only** until MIAMI confirms more for standard IDX. |
| Restricted fields | Rules §30.7.2–30.7.4, §30.1 | Explicit `$select` allow-lists; showing instructions, private remarks, agent email (unless it is the broker-selected attribution contact), listing agreement, seller data and compensation are never requested. |
| Display broker identity | Rules §30.5.3, §30.6.7 | "Presented by Weston International Realty, Licensed Real Estate Broker, Florida." with results. |
| Corrections | Rules §30.6.9 | "To report inaccurate listing information, contact …". |
| No redistribution | Sched. A §6 | Favorites API is same-origin, capped and rate-limited; MLS photos are not used as social images; no sitemap of listings. |
| Licensed domain only | Sched. A §7, Sched. B §1–2 | `MLS_ALLOWED_HOSTS` guard on search, detail, favorites and the proxy. |
| Anti-scraping | Sched. A §1 | Per-visitor limits, process-wide request budget, input validation (§7). |

## 6. Refresh and expiration

| Layer | Lifetime | Notes |
|---|---|---|
| Search results (memory) | 5 min | Per filter set and page |
| Listing detail, favorites, related (memory) | 10 min | |
| Existence check (proxy memory) | 10 min | Key-only answer |
| Browser / CDN | none | Listing pages: `Cache-Control: private, no-cache, no-store`; API: `no-store` |
| Disk | none | Listing pages are rendered per request (`connection()`); verified no listing pages are written to `.next` route cache; MLS photos bypass the image cache |

Entries expire on schedule and are discarded on restart; failed requests are never cached; stale data is never served after expiry. Maximum data age is **10 minutes**, within both **Schedule A §5 (24 hours)** and the stricter **MLS Rules §30.6.5 (12 hours)**. The stricter rule is applied in documentation and must not be exceeded if caching is ever lengthened.

## 7. Security and abuse protection

- **Token:** kept in a `server-only` module and read from runtime environment variables. It is sent only as an `Authorization` header to `BRIDGE_API_BASE_URL` (HTTPS). It is verified absent from HTML, client bundles, the build output, the browser console and server logs.
- **Logs:** record only the HTTP status and a failure category, never tokens, queries or response bodies.
- **Input validation:**
  - numeric bounds;
  - location slugs from a fixed list;
  - enumerated property types;
  - free text limited to letters, digits and basic punctuation (≤ 5 terms);
  - escaped OData literals.

  Impossible queries return no results without calling Bridge.
- **`/api/properties`:**
  - same-origin only (a browser check, not a security boundary);
  - ≤ 24 valid ids;
  - rate-limited;
  - `noindex` and `no-store`;
  - returns normalized, display-safe fields only.
- **Failures:** an 8-second timeout covers both the request and reading the body. All of these become the "Listing search is temporarily unavailable" state (with direct contact details), never an error page:
  - invalid JSON;
  - interrupted or stalled bodies;
  - unexpected shapes;
  - non-2xx responses.

  Error bodies are discarded unread.

### Bridge request budget (`bridge-client.ts`)

Bridge allows **5,000 requests/hour** and **334 per burst window** (about a minute) per token.

| Layer | Limit | Notes |
|---|---|---|
| Per-process budget | 100/minute, 2,000/hour | `proxy.ts` and page rendering each load their own copy, so together ≤ 200/minute and ≤ 4,000/hour. |
| Optional requests | stop when fewer than 500 of the process's hourly budget are left | Related listings and the proxy's 404 pre-check. Without them, the page shows no related listings, and a removed listing gets the page's own "not found" state. |
| Bridge `Application-RateLimit-Remaining` | ≤ 600: optional requests pause; ≤ 150: **all** requests pause | Until `Application-RateLimit-Reset` (ISO timestamp). |
| Bridge `Burst-RateLimit-Remaining` | ≤ 60: optional requests pause; ≤ 20: all pause | Until `Burst-RateLimit-Reset`. |
| HTTP 429 | pause for `Retry-After` (seconds or HTTP-date); otherwise until an exhausted bucket's reset; otherwise 60 s | Every pause lasts at least 5 s and at most 1 hour. |

Paused requests fail fast without calling Bridge and show the busy state. Cached results keep being served.

Bridge's headers count every request made with the token, so they act as a second, shared signal on top of the in-memory budgets. They are **not** perfect cross-process coordination. Each process learns the quota only from its own responses, so a process that has been idle can send a few requests before it sees a low count. The reserves above are sized for that.

### Per-visitor limits (`rate-limit.ts`)

| Operation | Short window | Hourly cap |
|---|---|---|
| Search page | 60 / 5 min | 200/hour, shared across search, detail and saved lookups |
| Detail page | 120 / 5 min | (shared) |
| Saved-properties API | 30 / 5 min | (shared) |
| Proxy existence check | 120 / 5 min | 200/hour (separate process) |
| Inquiry form | 5 / 10 min | — |

**What the limits count.** Limits count requests, including ones answered from cache. A visitor at the hourly cap can cause at most about 400 page-side Bridge requests, because a detail view can make 2. That is a fifth of one process's hourly budget.

**Memory.** The tracking tables are bounded: 10,000 visitors each, holding at most one timestamp per allowed request. When a table is full, the least recently active tenth is dropped in one batch, so no request scans the table.

**Eviction.** A visitor who keeps making requests stays at the end of the table and keeps their count. Only an identity that has gone quiet can be dropped. That matters only when someone controls more than about 1,000 identities, and the process budget limits them anyway.

### Visitor address and host behind Hostinger's proxy

The app sees only request headers, never the network peer. Any header can be forged unless the hosting proxy overwrites or appends it. Two settings, both **off by default**:

| Variable | Default (unverified) | After verification |
|---|---|---|
| `CLIENT_IP_HEADER` | Best effort: the last `X-Forwarded-For` entry, else `X-Real-IP`, validated as an IP; anything else goes to one shared "unknown" bucket. Forgeable if the proxy passes client values through. IPv6 is not grouped. | The header the proxy sets: `x-forwarded-for` (with `TRUSTED_PROXY_COUNT`, default 1 = last entry) or `x-real-ip`. IPv6 is grouped by /64. |
| `MLS_HOST_HEADER` | `host`; `X-Forwarded-Host` is ignored. If the proxy passes an internal `Host`, MLS data stays hidden (fails closed). | `x-forwarded-host`, only if the proxy overwrites it. |

Until the visitor header is verified, **treat per-visitor limits as best effort**: someone rotating forged addresses can get around them. The per-process Bridge budget and Bridge's quota headers still cap upstream usage. A synthetic test confirmed this: of 150 uncached searches from rotating forged addresses, only as many reached Bridge as the per-minute budget allowed, and the rest got the busy state.

**Verification procedure (no visitor addresses exposed):**

1. In the hosting panel, set `PROXY_DIAGNOSTICS_KEY` to a random value of at least 24 characters, then restart. Without the key, `GET /api/diagnostics/proxy` returns 404.
2. From your own connection, run:
   ```
   curl -s https://wirealty.us/api/diagnostics/proxy \
     -H "x-diagnostics-key: <key>" \
     -H "x-forwarded-for: 203.0.113.77" -H "x-real-ip: 203.0.113.77" \
     -H "x-forwarded-host: probe.invalid" \
     -H "x-diagnostics-expect-ip: <your public IP>"
   ```
   The response contains only booleans and counts. `203.0.113.77` is a documentation-only address, and your own IP is compared but never echoed.
3. Read the result:
   - `forwardedFor.last.isExpected: true` and `last.isProbe: false`: the proxy appends your real address. Set `CLIENT_IP_HEADER=x-forwarded-for`, with `TRUSTED_PROXY_COUNT=1` (or the number of proxy hops if `entries` shows more).
   - `realIp.isExpected: true`: the proxy overwrites `X-Real-IP`. `CLIENT_IP_HEADER=x-real-ip` is the simplest choice.
   - `last.isProbe: true`, or nothing matches: the forwarded headers are client-controlled. Leave `CLIENT_IP_HEADER` unset and ask Hostinger which header carries the client address.
   - `host.hostIsLicensed: true`: keep `MLS_HOST_HEADER` unset.
   - `host.hostIsLicensed: false`, with `forwardedHostIsProbe: false` and `forwardedHostIsLicensed: true`: the proxy overwrites `X-Forwarded-Host`, so set `MLS_HOST_HEADER=x-forwarded-host`.
   - `forwardedHostIsProbe: true`: the client controls `X-Forwarded-Host`. Never use it.
   - `configured.mlsHostAllowedNow` confirms the result with the current settings.
4. Remove `PROXY_DIAGNOSTICS_KEY` and restart.

### Crawlers

`robots.txt` disallows `/api/` and `/listings?`. The second covers every filtered, sorted or paginated search, each of which is a live MLS query. `/listings` and listing pages stay crawlable, and every search variant already declares `/listings` as its canonical URL. This only guides compliant crawlers; the limits above are the enforcement.

### Real 404s for unavailable listings

`proxy.ts` (which runs before streaming) checks listing URLs:

- malformed slug, or an MLS URL on an unlicensed host → 404, no request;
- otherwise `listingExists()` asks Bridge for **`ListingKey` only** (`$top=1`, IDX guard) and remembers the answer for 10 minutes;
- link **prefetches are excluded** by the proxy matcher (`next-router-prefetch`), so search pages never trigger lookups;
- if Bridge is unavailable the request continues to the page (fails open), which shows its own state.

Measured against a synthetic Bridge double: first view of a listing = 3 requests (existence, detail, related; the last two are skipped when quota is low); repeat view = 0; 20 simultaneous identical views or searches = 1 set of requests; a gone listing = HTTP 404 after 1 key-only request, 0 on repeat. Proxy code cannot share memory with page rendering (Next.js guidance), hence the separate minimal check rather than reusing the detail fetch.

## 8. Verification completed

- `npm test`: **124 synthetic-data tests**. New in this round: Bridge quota headers, Retry-After, burst and hourly exhaustion, per-process budgets, body-read failures and timeouts, request de-duplication, bounded rate-limit tables, the shared hourly cap, forged forwarding headers, robots rules and the diagnostics endpoint. Also covered: type and price mapping, flag-based availability, dual-listing sale price, attribution contact, address suppression in serialized output, restricted-field exclusion, IDX guard, query building/escaping, price-filter/sort rules, paging cap, slugs, URL validation, caching, rate limiting, source selection, licensed-host guard, existence check, schedule wording).
- Typecheck, lint, **Webpack production build** pass.
- Synthetic Bridge double: visual review of cards, dual pricing, attribution, controls placed off photos, mobile gallery; request counts and 404 behavior; host guard.
- **Live feed, structural assertions only** (no listing content copied): search, filters, sort, map, detail, favorites, paging cap (page 1,112), withheld addresses (no street, no pin, stripped in API), commercial leases show no figures, `403` cross-site API, `404` malformed and gone listings, `no-store` headers, nothing written to disk.
- **Live leak audit**: protected values pulled from Bridge for 6 withheld-address and 6 restricted-field listings — **0 occurrences** in page HTML, `<head>` metadata, JSON-LD, API responses, browser console or server logs; token absent everywhere.
- Default modes: public build with credentials but no opt-in shows no MLS data or fixtures and makes no Bridge calls; development defaults to fixtures.
- **Local live run (December 2, 2026), structural assertions only:**
  - **Filter consistency, 30/30.** Site totals equal independent Bridge `$count` queries for all, commercial, residential, sale and lease in each category, multifamily (including Residential Income), each commercial and residential type, the three counties, a city, price range, building size, units, beds/baths, ZIP and keyword search, and the commercial price sort.
  - **Desktop (1440 px).** Card status labels match the sale/lease filter. Commercial lease cards show no lease figures, only "Contact for lease rate". Unflagged "Available" cards show no amount. Price range, size, units and price sorts hold. Pagination has no overlap between pages, and the page cap is 1,112 with its notice. Map pins match the rows. Every card carries the courtesy line.
  - **Detail pages** (multifamily, condo, commercial lease) have the firm credit, MLS #, update time, accuracy notice, copyright and corrections contact. No UI sits on photos, 0 images are broken, and the lightbox works.
  - **Saved items.** Favorites and saved searches round-trip.
  - **Withheld addresses.** Generic title, notice shown, no map pin, no street number in the slug.
  - **Unavailable listings.** A Closed listing key, an unknown key and a malformed slug all return `404`.
  - **Clean run.** 0 failed requests, 0 page errors, no `[bridge]` warnings in the server log.
  - **Phone (390 px).** No horizontal overflow. Across about 270 scroll positions on three detail pages, the sticky bar never overlapped protected content while visible and was always inert while hidden.
- **Production host check** (`next start`, `LISTINGS_SOURCE=bridge`): MLS data, detail pages and saved-property API results appear only for `wirealty.us`. `localhost`, `127.0.0.1`, a LAN IP, a tunnel host, a `*.hostingersite.com` host and `www.wirealty.us` get the pending state, `404` detail pages and empty API results. Without the opt-in, no host shows MLS data. The token is absent from `.next` and all project files.

## 9. Remaining external approvals (blockers)

1. **Copyright wording.** Schedule A §10 ("Copyright Southeast Florida Multiple Listing Service © YYYY" or "Copyright SEFMLS © YYYY" … "is a violation of the terms of use, and may violate federal and state law") and Schedule C §3 ("Copyright Southeast Florida MLS a/k/a SEFMLS © YYYY" … "and may be a violation of federal and state law") differ. Ask MIAMI (MLSIDX@miamire.com) which exact text to display. `confirmed` stays `false`.
2. **Executed agreement.** The schedules reviewed are from a supplied copy of the May 14, 2024 template, not the signed Bridge agreement. Obtain and archive the executed copy and compare.
3. **Website notice / Schedule B.** Confirm MIAMI has the written notice of the website and the Schedule B domain (`wirealty.us`) and any subdomains. Decide on `www`: redirect it to `wirealty.us`, or disclose it and add it to `MLS_ALLOWED_HOSTS`.
4. **Quarterly reports** (Schedule B §3): due within 10 calendar days after each quarter — **Jan 10, Apr 10, Jul 10, Oct 10** — on MIAMI's current form (websites, subdomains, IP addresses). First report after launch: **January 10, 2027** if live in Q4 2026. Keep the Bridge dashboard accurate (Schedule B §14).
5. **Technology provider.** The "No Third Party Vendor" form was selected; confirm whether Solid Code Solutions must be named or approved.
6. **Main agreement §III.B/§III.C** (not reviewed here): licensed-data and generative-AI restrictions, secure-access obligations and 24-hour incident notification. Operationally: no MLS data was placed in AI tools during this work; if the token is ever exposed, rotate it in Bridge and notify MIAMI within 24 hours.
7. **Statuses and agent name.** Confirm whether standard IDX may show statuses beyond Active, and whether the listing agent's name should be displayed.
8. **Hostinger proxy headers.** Before enabling MLS data, run the §7 verification procedure. It shows whether `Host` carries `wirealty.us` (otherwise MLS data stays hidden), and which header, if any, reliably carries the visitor address for `CLIENT_IP_HEADER`. Until then, per-visitor limits are best effort.

## 10. Known limitations

- Rate limits and caches are per server instance (memory), and proxy.ts and page rendering are separate instances. Bridge's quota headers narrow the gap but are not exact coordination. Several server instances would need a shared store.
- Dual commercial listings showing a sale price are not matched by price filters (OData cannot compare `ListingId` with `MIAMIRE_ForSaleMLSNumber`).
- Unflagged commercial records (~3.3k) appear only in searches without a sale/lease choice.
- On phones, the sticky "Call / Request information" bar slides away whenever an element marked `data-mls-protected` (MLS photo gallery, firm credit, MLS notices) reaches the strip it occupies, and is removed from the tab order while hidden (`mobile-inquiry-bar.tsx`). New MLS content placed on the detail page must carry that attribute.
- A rewritten 404 (`/_not-found-proxy`) logs a development-only hydration warning for the header's active-nav link, because the server sees the rewritten path. It is cosmetic and predates the MLS work.
- Maps are regional (county SVG with pins); street maps would need a tile provider.
- Excluded categories (land, business opportunities, hospitality, mobile homes) are not searchable.
- No MLS sitemap, alerts, saved-search emails, sold data or bulk sync — out of scope.
