# ING-4 · Server API events: `POST /e` with a bearer token

**Priority:** P0 · **Area:** Ingest · **Type:** Feature

## User story

As the owner, I want app backends to send batches of API calls, so I can see which routes are used,
how often they fail and how slow they are.

## Description

DESIGN.md § Integration (backends) and § Ingest rules. Same `POST /e` route as [ING-3](ING-3.md);
the `Authorization` header picks this path.

## Current situation (as-is)

Nothing exists.

## Desired result (to-be)

- `Authorization: Bearer <token>` → site from `sites.json`; unknown token → 401.
- Body: JSON array of `{ ts, method, route, status, durationMs, ua? }`, ≤ 16 KB, inserted in one
  transaction as `type = 'api'`.
- Route normalisation on the server: numeric, UUID and long-hex segments become `:id`; query string
  dropped.
- Entries with a bot UA go to `bot_hits` instead.

## Acceptance criteria

- [ ] A valid batch of 3 lands as 3 rows; a wrong token gets 401 and stores nothing.
- [ ] A malformed entry rejects the whole batch with 400 (no half-written batch).
- [ ] `/api/items/42`, `/api/items/3f2a…uuid`, `/api/items/abcdef0123456789` all store as `/api/items/:id`.
- [ ] `/api/items/:id` sent by Express is stored unchanged.
- [ ] Token comparison is constant-time (`crypto.timingSafeEqual`).
