# jacket — design

Self-made usage tracking for the self-hosted sites. Code name `jacket` (neutral on purpose:
ad-block lists match names like `tracker.`, `stats.`, `analytics.`, `/track`, `/collect`).

## What it records

| Kind | Source | Fields |
|---|---|---|
| Page view | browser script | site, ts, path, referrer, screen w×h, viewport w×h, language, raw UA, browser + major version, OS, device type |
| API call | server middleware | site, ts, method, route, status, duration ms |
| Bot hit | either, when UA matches `bot\|crawl\|spider` | daily count per (day, site, bot name, path/route) — never raw rows |

Not recorded: IPs, cookies, unique visitors, country, query strings and hashes (stripped from path
and referrer, they can carry tokens), WebSocket traffic, bots fetching HTML only (they run no JS).

## Shape

One Node/TS process, one SQLite file, one systemd unit, two ports:

```
visitor browser ──POST https://jacket.domain.com/e──► Caddy ──► :8101 public  (GET /s.js, POST /e only)
app backends ────POST $JACKET_URL/e + Bearer token───────────────► :8101 public
you (LAN) ──────────────────────────────────────────────────────► :8100 private (dashboard + read API, no login)
```

- **Public port** `127.0.0.1:8101` (LAN IP if Caddy moves to another machine). Caddy block:
  `jacket.domain.com { reverse_proxy 127.0.0.1:8101 }`.
- **Private port** `0.0.0.0:8100`, firewalled to the LAN. No login — it is never exposed.
- Code keeps `ingest/` and `dashboard/` as separate modules so they can split into two processes later.
- Runtime: Node with built-in TS stripping, `node:http`, `node:sqlite`. Dashboard: React + Vite, built
  to static files served by the private port. Charts: hand-written SVG; top lists are tables with CSS bars.

## Sites

`/opt/jacket/data/sites.json`:

```json
[{ "name": "portfolio", "origins": ["https://portfolio.domain.com"], "token": "<random>" }]
```

- Browser events: identified by the `Origin` header; unknown origin → dropped (drops localhost dev too).
- Server events: identified by the bearer token; unknown token → 401.
- Adding a site = one `sites.json` entry + the snippet below.

## Integration

**Frontends** — one tag in the root layout:

```html
<script defer src="https://jacket.domain.com/s.js"></script>
```

The script sends a page view on load and on SPA navigation (`pushState` / `popstate`), via
`navigator.sendBeacon` with a `text/plain` body (simple request: no CORS preflight, response unread).

**Backends** — a ~15-line middleware copy-pasted from `README.md`, one variant per server type. It
skips health checks, buffers in memory, flushes every few seconds with a short timeout, and drops the
batch on failure. Config per app: `JACKET_URL`, `JACKET_TOKEN`.

| Site | Script tag in | Middleware |
|---|---|---|
| collections | `src/routes/root.tsx` | Express |
| money-mosaic-vibe | `src/index.html` | Express |
| scuffed-dnd | `src/client/routes/__root.tsx` | TanStack Start |
| swap | `apps/web/index.html` | none — its only non-static endpoint is the `/ws` WebSocket |
| portfolio | `src/layouts/Livery.astro` | none — static |
| nye-quiz | `index.html`, only if it goes live | none — static |
| wled-32x8-matrix | not tracked (LAN tool) | — |

Route names: Express sends its route template (`/api/items/:id`); otherwise the raw path. The tracker
also replaces numeric / UUID / long-hex segments with `:id`, so raw paths still group.

## Ingest rules

- Body limit 16 KB. Browser body: one page-view JSON. Server body: JSON array of API events.
- Rate limit per IP (from `X-Forwarded-For` set by Caddy), in memory, browser events only. IP is not stored.
- UA parsing: hand-written regexes (Chrome, Edge, Firefox, Safari, Samsung, Opera / Windows, macOS,
  iOS, Android, Linux / mobile, tablet, desktop), anything else → `Other`. Raw UA kept for re-parsing.
- Bots: name from UA (Googlebot, bingbot, GPTBot, …, else `other-bot`), upserted into `bot_hits`.
- Health checks (`/healthz`, `/api/health`) are skipped in the middleware.

## Storage

```sql
events   (id, ts, site, type /* 'page' | 'api' */, name /* free for future custom events */,
          path, referrer, screen_w, screen_h, viewport_w, viewport_h, lang, ua,
          browser, browser_version, os, device, method, status, duration_ms)
bot_hits (day, site, bot, path, hits, PRIMARY KEY (day, site, bot, path))
```

Raw rows, queried directly; a daily job deletes rows older than 12 months. Rollups only if queries get slow.

## Dashboard

One page: site picker (one site / all) + date range (presets or custom dates). The whole view lives in the URL.
Traffic leads, API health follows.

- **Traffic** — page views or API calls: a heatmap (site × hour / day / week) over stacked columns, split by site,
  device type, browser or OS (API calls: site or status). Click a cell or drag over the columns to zoom.
- **Page view breakdown** — top pages, referrers, browser, OS, device type, screen, viewport, language. Click a row to
  filter by it.
- **API routes** — p50 to p95 per route on one log scale, call count, and a mark on failing, refusing or slow routes;
  a route opens to its count, 4xx, 5xx, p50 and p95. Below it, API calls by status over time.
- **Bots** — top bots and what they hit.

Filters narrow page views only: API calls carry no page or browser, and `bot_hits` holds daily counts.

Every site keeps one colour (`--site-1` to `--site-5` in `dashboard/src/style.css`, checked for colour blindness; later
sites share grey), used in every chart and bar. Purple means selected, red and amber mean trouble. Light and dark follow
the system. The font (Overpass) is served by jacket itself.

## Deploy

`/opt/jacket` (git checkout), data in `/opt/jacket/data/` (`jacket.sqlite`, `sites.json`), settings in
`/etc/jacket.env`, systemd unit `jacket.service` — same pattern as collections and swap.

## Out of v1

Custom in-app events (the `type` / `name` columns leave room), country, unique visitors, bots that only
fetch HTML (possible later by reading Caddy's access log), WebSocket traffic.

## Check before relying on it

LAN devices hitting `jacket.domain.com` (money-mosaic at home) need the router to support NAT
loopback (hairpin NAT). Test once from a LAN device.
