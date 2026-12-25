# DASH-5 · Redesign: heatmap, stacked sites, filters, route speeds

**Priority:** P2 · **Area:** Dashboard · **Type:** Feature

## User story

As the owner, I want to see at a glance who visits which site and what they read, on desktop and phone, and dig in by
clicking, so I don't have to read tables of numbers.

## Description

DESIGN.md § Dashboard. Replaces the page and the read API of [DASH-1](DASH-1.md) to [DASH-4](DASH-4.md); everything they
showed is still there.

## Acceptance criteria

- [x] Heatmap per site and stacked columns share one time axis; every bar is split by site.
- [x] A click on a page, referrer or device value filters page views; the count matches the row clicked.
- [x] Custom dates, exact values on hover or with the arrow keys, drag (or Enter) to zoom.
- [x] The route table is a speed chart; the five numbers of a route open on click.
- [x] Site, dates, filters and chart choices survive a reload; old `?site=…&range=…` bookmarks still work.
- [x] On 690k synthetic events over 12 months every new query answers in 0.2 s or less. The routes query is unchanged and
      takes 1.5 s (see [DASH-3](DASH-3.md)).

## Notes

- Endpoints: `GET /api/series` (`type`, `group`, `edges`), `GET /api/top` (`list`), `/api/routes`, `/api/bots`.
  `/api/summary`, `/api/pages` and `/api/device` are gone.
- The browser sends the bucket edges, because only it knows the owner's calendar days: on the days the clock changes, a
  day is 23 or 25 hours. Buckets are hours up to 2 days, days up to 62, weeks beyond.
- Presets now cover whole calendar days, today included, instead of a rolling window.
- Route marks: from 1% failed or 5% refused with at least 3 such calls, or a p95 of 1 s. First guesses: tune them at the
  top of `dashboard/src/routes.tsx`.
