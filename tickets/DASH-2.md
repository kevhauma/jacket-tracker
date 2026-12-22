# DASH-2 · Pages and Device sections

**Priority:** P2 · **Area:** Dashboard · **Type:** Feature

## User story

As the owner, I want to see views over time, top pages, top referrers and what devices visitors use,
so I know what gets read and what to design for.

## Description

DESIGN.md § Dashboard: Pages and Device.

## Current situation (as-is)

Shell and read API from [DASH-1](DASH-1.md).

## Desired result (to-be)

- Pages: views over time (hour buckets for ≤ 2 days, else days), top 20 pages, top 20 referrers
  (own-site referrers hidden).
- Device: browser, OS, device type, screen sizes, viewport sizes, language — each a top list with
  share in %.

## Acceptance criteria

- [x] Counts match a hand-written SQL query on the same range (test with fixture rows).
- [x] Buckets with no views show as 0, not as gaps.
- [x] "All sites" sums across sites; a top page row then shows its site.

## Notes

- `GET /api/pages` and `GET /api/device` in `src/dashboard/server.ts`; the views-over-time series is the one the
  Events summary uses.
- Own-site referrer: its origin maps (via `sites.json`) to the same site as the view. A referrer from another of
  the owner's sites is kept. Referrers are summed across sites under "All sites".
- Device lists are the top 10 each; the share is of all page views in the range, so a view without that field (no
  screen size, say) lowers every share a little instead of being dropped from the total.
