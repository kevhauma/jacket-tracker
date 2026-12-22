# INT-3 · money-mosaic-vibe: script tag + middleware (hairpin NAT check)

**Priority:** P2 · **Area:** Integration · **Type:** Feature

## User story

As the owner, I want money-mosaic-vibe tracked like collections, so I see its usage too.

## Description

money-mosaic runs at home, so its browsers and backend reach `jacket.domain.com` from inside the LAN.
That only works if the router supports NAT loopback (DESIGN.md § Check before relying on it).

## Current situation (as-is)

- [index.html:10](../../money-mosaic-vibe/src/index.html#L10) closes `<head>`.
- [app.ts:59-83](../../money-mosaic-vibe/server/src/app.ts#L59) mounts the Express routers; health is
  `createHealthRouter` under `/api`.

## Desired result (to-be)

- Script tag in `src/index.html` (production build only).
- Express snippet from [INT-1](INT-1.md) mounted before the routers in `app.ts`.
- If hairpin NAT does not work: the backend uses `JACKET_URL=http://<lan-ip>:8101` (bind the public
  port on the LAN IP), and browser page views from the LAN are accepted as lost.

## Acceptance criteria

- [ ] From a LAN device, `https://jacket.domain.com/s.js` loads (hairpin NAT check, result noted here).
- [ ] A page view and an API call from money-mosaic land in jacket. (API half checked against a local jacket:
      `/api/categories/:id` 200 and others landed. Page view left for the deploy: the served page carries the tag)
- [x] Health checks are not recorded. (`/api/health` added no row; covered by `jacket.spec.ts`)
- [x] Transaction data never leaves the app: only route templates, never paths with IBANs or amounts.
      (`jacket.spec.ts` against the real app; it fails with the README fallback, which sends
      `/api/transactions/BE68539007547034`)

## Notes

- Done in money-mosaic-vibe as TICKET-SRV-24 (`a642e83c`, branch `feature/v3-server-accounts`: the server only
  exists there). `server/src/middleware/jacket.ts` on `/api` and `/mcp`, mounted first.
- The copy differs from README § Backend middleware: an unmatched request sends `/(unknown)`, never the path. A
  401 from `requireAuth` or a 404 leaves `req.route` unset; an error passed to `next()` keeps `req.route` but
  resets `req.baseUrl` to `""`, so the README version would send `/:id` there. That last case also affects the
  README snippet and collections' copy (wrong label only, no leak, since collections sends raw paths anyway).
- The script tag is not in `src/index.html`: the server's SPA fallback (`mountStaticSite`) adds it before
  `</head>` when `JACKET_URL` is set, so the Angular build carries no domain and `ng serve` never gets it.
- Left for the deploy: `JACKET_URL` / `JACKET_TOKEN` in `/etc/money-mosaic-server.env` (the unit now reads it),
  a `money-mosaic` entry (origin `http://<server>:4300` + token) in `sites.json`, the hairpin NAT check. If
  hairpin NAT fails, `JACKET_URL=http://<lan-ip>:8101` also moves the script tag there.
