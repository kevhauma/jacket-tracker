# INT-5 · swap and portfolio: script tag only

**Priority:** P2 · **Area:** Integration · **Type:** Feature

## User story

As the owner, I want page views for swap and portfolio, so I see who plays and who reads.

## Description

Neither has HTTP API routes worth tracking (swap only has the `/ws` WebSocket; portfolio is static),
so only the script tag.

## Current situation (as-is)

- [swap/apps/web/index.html:11](../../swap/apps/web/index.html#L11) closes `<head>`.
- [portfolio/src/layouts/Livery.astro:62](../../portfolio/src/layouts/Livery.astro#L62) closes `<head>`.

## Desired result (to-be)

- Script tag in both, production only; a `sites.json` entry each (origin only, token unused).

## Acceptance criteria

- [ ] A page view from each site lands in jacket.
- [ ] Portfolio's page-transition navigation records one view per page, not two.
