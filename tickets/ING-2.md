# ING-2 · User agent parsing and bot detection

**Priority:** P0 · **Area:** Ingest · **Type:** Feature

## User story

As the owner, I want each event labelled with browser, OS and device type, and bots counted apart,
so the device numbers are about people.

## Description

DESIGN.md § Ingest rules: hand-written regexes, no dependency. Raw UA is kept so old rows can be
re-parsed when the regexes improve.

## Current situation (as-is)

Nothing exists.

## Desired result (to-be)

- `src/ingest/ua.ts`: `parseUa(ua) → { browser, browserVersion, os, device } | { bot }`.
- Browsers: Chrome, Edge, Firefox, Safari, Samsung, Opera, else `Other`. Order matters: Edge and
  Opera and Samsung UAs also contain `Chrome`; Chrome UAs also contain `Safari`.
- OS: Windows, macOS, iOS, Android, Linux, else `Other`. Device: mobile, tablet, desktop.
- Bots: UA matching `bot|crawl|spider` (case-insensitive) → named (Googlebot, bingbot, GPTBot, …)
  else `other-bot`.

## Acceptance criteria

- [ ] Table test with real UA strings for each browser and OS listed above, including an iPad and
      an Android tablet.
- [ ] Edge, Opera and Samsung Internet are not reported as Chrome.
- [ ] Googlebot, bingbot, GPTBot and an unknown `FooCrawler` are detected as bots.
- [ ] An empty or missing UA returns `Other` / `Other` / `desktop`, never throws.

## Notes

- iPadOS reports a macOS UA; without JS hints it lands as desktop macOS. Accepted for v1.
