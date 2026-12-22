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

- [ ] A page view from each site lands in jacket. (Locally: built with `JACKET_URL` pointing at a local jacket,
      headless Chrome on the previews → 1 `page` row for swap, 5 for portfolio. Built without it: no tag, no
      placeholder. Production left for the deploy)
- [x] Portfolio's page-transition navigation records one view per page, not two. (No ClientRouter: section changes
      are full loads with CSS view transitions, one view each; the projects manual's `pushState` leaf turn and its
      back button sent one view each, and `s.js` loaded once)

## Notes

- swap: ticket INF-3 (`251e153`), a build-only `jacket` plugin in `apps/web/vite.config.ts` adds the tag when
  `JACKET_URL` is set at build time (shell or git-ignored `apps/web/.env.production.local`, which the Docker
  build's `COPY . .` picks up). Documented in swap's `DEPLOY.md`.
- portfolio: `5b85e4e`, `Livery.astro` adds the tag when `import.meta.env.PROD` and `JACKET_URL` at build time;
  `.env*.local` git-ignored. Its deploy notes are untracked locally and still need the line:
  `JACKET_URL=https://jacket.<domain>` in `/var/www/portfolio/.env.production.local`.
- Left for the deploy: set `JACKET_URL` for both builds, add `swap` and `portfolio` (origins only) to `sites.json`,
  rebuild, check one view each lands.
- Seen while checking, not fixed (jacket's `s.js`): a page restored from the back/forward cache sends no view; a
  full page load inside the same site stores that site's previous page as referrer (the dashboard hides it as an
  own-site referrer).
