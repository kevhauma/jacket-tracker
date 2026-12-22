# ING-3 · Browser page views: `GET /s.js`, `POST /e`

**Priority:** P0 · **Area:** Ingest · **Type:** Feature

## User story

As the owner, I want one script tag that records a page view on load and on every SPA navigation,
so every site gets page stats without code changes.

## Description

DESIGN.md § Integration (frontends) and § Ingest rules. The public port serves only these two
routes; everything else is 404.

## Current situation (as-is)

Nothing exists.

## Desired result (to-be)

- `GET /s.js`: a small plain-JS file (no build step) that sends a page view on load and after
  `history.pushState` / `popstate`, via `navigator.sendBeacon(url, text/plain JSON)`. The URL is
  derived from the script's own `src`, so no site config is needed.
- Payload: path, referrer, screen w×h, viewport w×h, language. Query string and hash are stripped
  from path and referrer in the script **and** again on the server.
- `POST /e` without `Authorization`: site from the `Origin` header via `sites.json`; unknown origin
  → 204 and dropped. Body ≤ 16 KB, else 413. UA from the request header, parsed by [ING-2](ING-2.md).
  Bot UAs go to `bot_hits`, not `events`.
- Rate limit per IP from the first `X-Forwarded-For` entry, in memory (e.g. 60 events / minute).
  The IP is never written anywhere.

## Acceptance criteria

- [ ] A page view from a known origin lands as one `events` row with `type = 'page'`.
- [ ] Unknown origin, `localhost` origin and a missing origin are dropped.
- [ ] `/a?token=x#y` is stored as `/a`; a referrer with a query is stored without it.
- [ ] A 17 KB body gets 413 and nothing is stored.
- [ ] The 61st event in a minute from one IP is dropped; another IP is not affected.
- [ ] Two quick `pushState` calls to the same path do not record two views (dedupe on same path).
- [ ] `s.js` is under 1 KB and served with a short cache (e.g. `max-age=3600`).

## Notes

- `text/plain` keeps it a simple CORS request: no preflight, and the response is never read, so no
  `Access-Control-Allow-Origin` is needed.
- None of the sites set a `script-src` / `connect-src` CSP today (collections only sets
  `frame-ancestors`), so the tag works as-is. Re-check if a site adds a CSP.
