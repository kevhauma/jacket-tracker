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

- [ ] A page view and an API call from scuffed-dnd land in jacket.
- [ ] Raw paths with ids group under `:id` on the API section.
- [ ] scuffed-dnd's own boundary tests still pass (no second listener).
