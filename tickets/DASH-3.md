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

- [ ] p50 / p95 match a known fixture (e.g. durations 1..100 → p50 50, p95 95).
- [ ] 4xx and 5xx are shown apart; 3xx counts as success.
- [ ] A 12-month range over the real data answers in under 1 s; if not, note it and consider rollups.

## Notes

- SQLite has no percentile function: use `ROW_NUMBER()` over `duration_ms` per route, or sort in JS
  for the selected route set.
