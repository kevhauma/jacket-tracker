# INT-1 · Backend middleware snippets in README

**Priority:** P1 · **Area:** Integration · **Type:** Feature

## User story

As the owner, I want a copy-paste middleware per server type, so wiring a backend is one paste and
two env vars, with no shared package to publish.

## Description

DESIGN.md § Integration (backends). One ~15-line snippet for Express, one for TanStack Start.

## Current situation (as-is)

Nothing exists.

## Desired result (to-be)

- Each snippet: records `{ ts, method, route, status, durationMs, ua }` on response finish, skips
  `/healthz` and `/api/health`, buffers in memory, flushes every 5 s with a 2 s timeout
  (`AbortSignal.timeout`), drops the batch on failure, does nothing when `JACKET_URL` is unset.
- Express route: `req.baseUrl + req.route.path` when a route matched, else the raw path.
- Buffer is capped (e.g. 500 entries) so a down tracker never grows memory.

## Acceptance criteria

- [ ] Both snippets are in `README.md` with the env vars they need.
- [ ] Each snippet is also a file under `examples/` covered by a test against a running jacket
      (events arrive; tracker down → the app still answers and memory stays capped).
- [ ] With `JACKET_URL` unset the middleware adds no timer and no work.
