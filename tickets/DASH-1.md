# DASH-1 · Read API + dashboard shell (site picker, date range)

**Priority:** P1 · **Area:** Dashboard · **Type:** Feature

## User story

As the owner, I want a dashboard on my LAN with a site picker and a date range, so I can look at the
data without writing SQL.

## Description

DESIGN.md § Dashboard and § Shape. React + Vite, built to static files served by the private port.
No login: the port is LAN-only.

## Current situation (as-is)

Nothing exists.

## Desired result (to-be)

- `dashboard/` Vite app; `npm run build` writes static files the private port serves.
- Read API on the private port: `GET /api/sites`, plus one endpoint per section (filled in by
  DASH-2..4), each taking `site` (or `all`) and `from` / `to`.
- Site picker and date range (presets: 24 h, 7 d, 30 d, 12 mo) kept in the URL query, so a view can
  be bookmarked.
- Shared pieces: an SVG line chart and a table with CSS bars.

## Acceptance criteria

- [ ] `http://<lan-ip>:8100/` loads the dashboard; reload keeps site and range.
- [ ] The read API rejects a bad `from` / `to` with 400 and never builds SQL by string concatenation.
- [ ] Empty data shows an empty state, not an error.
- [ ] The read API is not reachable on the public port.
