# DASH-3 · API section: count, error rate, p50 / p95

**Priority:** P2 · **Area:** Dashboard · **Type:** Feature

## User story

As the owner, I want per-route counts, error rates and latency, so I spot slow or failing endpoints.

## Description

DESIGN.md § Dashboard: API.

## Current situation (as-is)

Shell and read API from [DASH-1](DASH-1.md).

## Desired result (to-be)

- Requests over time (same buckets as [DASH-2](DASH-2.md)).
- Table per `(method, route)`: count, 4xx %, 5xx %, p50 and p95 `duration_ms`, sortable.

## Acceptance criteria

- [x] p50 / p95 match a known fixture (e.g. durations 1..100 → p50 50, p95 95).
- [x] 4xx and 5xx are shown apart; 3xx counts as success.
- [ ] A 12-month range over the real data answers in under 1 s; if not, note it and consider rollups. (No real data
      yet. On 1M synthetic events over 12 months, half of them API calls: the routes query takes 3.6 s for all sites
      and 1.2 s for one; every other section query 0.3–1.1 s. Under 1 s for routes needs roughly < 150k API calls a
      year. Recheck once the sites have sent a few months of traffic.)

## Notes

- SQLite has no percentile function: use `ROW_NUMBER()` over `duration_ms` per route, or sort in JS
  for the selected route set.
- Done as `GET /api/routes`: nearest-rank percentiles (the row at ceil(p × count)) via `ROW_NUMBER()`, grouped per
  `(site, method, route)` so "All sites" keeps each site's routes apart. Top 100 routes by count; the table sorts
  those in the browser.
- The benchmark found the grouping queries walking the `(site, ts)` index with a table lookup per row (6 s instead
  of 0.8 s). `GROUP BY +site` keeps them on a sequential scan; that fix covers DASH-1's per-site totals and DASH-2's
  top pages too.
