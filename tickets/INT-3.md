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
- [ ] A page view and an API call from money-mosaic land in jacket.
- [ ] Health checks are not recorded.
- [ ] Transaction data never leaves the app: only route templates, never paths with IBANs or amounts.
