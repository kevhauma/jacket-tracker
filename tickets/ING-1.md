# ING-1 · SQLite storage, sites.json and retention

**Priority:** P0 · **Area:** Ingest · **Type:** Feature

## User story

As the owner, I want events stored in one SQLite file and sites defined in one JSON file, so adding
a site is one entry and the data stays small.

## Description

DESIGN.md § Storage and § Sites.

## Current situation (as-is)

Nothing exists.

## Desired result (to-be)

- `src/db.ts` opens `$DATA_DIR/jacket.sqlite` with `node:sqlite`, WAL mode, and creates `events` and
  `bot_hits` exactly as in DESIGN.md (`CREATE TABLE IF NOT EXISTS`).
- Index on `events (site, ts)`.
- `src/sites.ts` loads `$DATA_DIR/sites.json` at start and exposes lookups by origin and by token.
- A daily timer deletes `events` and `bot_hits` rows older than 12 months.

## Acceptance criteria

- [ ] A fresh `DATA_DIR` gets the schema on first start; a second start changes nothing.
- [ ] An invalid or missing `sites.json` stops the process with a clear error (no silent empty list).
- [ ] Origin lookup is exact (`https://a.com` does not match `https://a.com.evil.com`).
- [ ] Retention deletes a 13-month-old row and keeps an 11-month-old one (test).

## Notes

- `sites.json` holds tokens: keep it out of git, mode 600 on the server.
- Reloading `sites.json` without restart: not needed, a restart takes a second.
