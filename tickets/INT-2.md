# INT-2 · collections: script tag + middleware

**Priority:** P1 · **Area:** Integration · **Type:** Feature

## User story

As the owner, I want collections to report page views and API calls, so it is the first site with
real data in jacket.

## Description

First integration; proves [ING-3](ING-3.md), [ING-4](ING-4.md) and [INT-1](INT-1.md) end to end.

## Current situation (as-is)

- [root.tsx:30-38](../../collections/src/routes/root.tsx#L30) renders `<head>`.
- [server.ts:65](../../collections/src/server.ts#L65) hands `/api` paths to the API handler; health
  check is in `server.ts`.
- Work in collections follows its own `coding-conventions` and `ticket-creator` skills: add a
  matching ticket there.

## Desired result (to-be)

- `<script defer src="https://jacket.domain.com/s.js"></script>` in `<head>` of `root.tsx`, only in
  production.
- Express snippet mounted before the API handler.
- `JACKET_URL`, `JACKET_TOKEN` in `/etc/collections.env`; a `collections` entry (origin + token) in
  `sites.json`.

## Acceptance criteria

- [ ] Opening two pages in production adds two `page` rows for `collections`.
- [ ] An API call adds an `api` row with the route template.
- [ ] Dev (`localhost`) sends nothing.
- [ ] Stopping jacket does not slow or break collections.
