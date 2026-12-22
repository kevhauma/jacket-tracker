# INT-4 · scuffed-dnd: script tag + TanStack Start middleware

**Priority:** P2 · **Area:** Integration · **Type:** Feature

## User story

As the owner, I want scuffed-dnd tracked, so I see which parts of the game get used.

## Description

TanStack Start has no Express route templates, so jacket's `:id` normalisation ([ING-4](ING-4.md))
does the grouping.

## Current situation (as-is)

- [__root.tsx:64](../../scuffed-dnd/src/client/routes/__root.tsx#L64) closes `<head>`.
- Requests go through `src/server/http/` (`nodeBridge`, `apiRouter`).

## Desired result (to-be)

- Script tag in `__root.tsx` `<head>`, production only.
- TanStack Start snippet from [INT-1](INT-1.md) at the request entry in `src/server/http/`.

## Acceptance criteria

- [ ] A page view and an API call from scuffed-dnd land in jacket. (Locally against a local jacket: `page` rows
      from headless Edge on `/sessions` and `/play`, `api` rows from curl. Production left for the deploy)
- [x] Raw paths with ids group under `:id` on the API section. (Two `/api/rulesets/<uuid>` calls → one route
      `/api/rulesets/:id`. scuffed-dnd sends its route table's template rather than the raw path, see Notes)
- [x] scuffed-dnd's own boundary tests still pass (no second listener). (`yarn run check` clean,
      `architecture/boundaries.test.ts` green, full vitest 4796/4796 under Node 22)

## Notes

- Done in scuffed-dnd as TICKET-POL-06 (`1f7e004`). `src/server/http/jacket.ts` wraps the `/api` handler only;
  `entry.ts` passes `JACKET_URL` to the render as request context and `__root.tsx`'s `head()` adds the tag.
- Differs from the README snippet: the route is `apiRouter`'s `reportedRoute(path)`, the route table's
  template, not the raw path. jacket's `:id` rule misses Better Auth account ids and invite codes, and invite
  codes and Better Auth reset tokens are bearer secrets. The auth subtree reports as `/api/auth/*`, a path no
  route answers as `/api/(unknown)`, so bots probing `/api/*` do not create one route each.
- scuffed-dnd's tests and dev server need Node 22 (`better-sqlite3` is built for it); Node 26 fails them.
- Left for the deploy: `JACKET_URL` / `JACKET_TOKEN` in the production `.env`, a `scuffed-dnd` entry (origin +
  token) in `sites.json`, one page view and one API call checked from production.
