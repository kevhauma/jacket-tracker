# DASH-4 · Bots section

**Priority:** P2 · **Area:** Dashboard · **Type:** Feature

## User story

As the owner, I want to see which bots visit and what they hit, so I know who crawls the sites.

## Description

DESIGN.md § Dashboard: Bots. Reads `bot_hits` (daily counts), never `events`.

## Current situation (as-is)

Shell and read API from [DASH-1](DASH-1.md).

## Desired result (to-be)

- Top bots by hits in the range; click a bot → its top paths.

## Acceptance criteria

- [x] Sums match `bot_hits` for the range (test with fixture rows).
- [x] The section notes that bots fetching HTML only are not counted.

## Notes

- `GET /api/bots`: top 20 bots, each with its top 10 `(site, path)` rows; the first bot's paths show until another
  is clicked.
- `bot_hits` is per UTC day, so a range reads every day it touches (`firstDay` to `lastDay`, shown in the section):
  the 24 h view covers two days. A `to` at exactly midnight does not pull in the day after.
