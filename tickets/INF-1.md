# INF-1 · Project skeleton: one process, two ports

**Priority:** P0 · **Area:** Infra · **Type:** Feature

## User story

As the owner, I want one Node process that listens on a public port and a private port, so ingest
and the dashboard can be built separately and split into two processes later.

## Description

DESIGN.md § Shape: Node with built-in TS stripping, `node:http`, `node:sqlite`, no framework on the
server. `ingest/` and `dashboard/` are separate modules; one entry file starts both listeners.

## Current situation (as-is)

- `tracking/` holds only `DESIGN.md`. No `package.json`, no git repo.
- Local Node is v26.13.1 (type stripping and `node:sqlite` need no flags). The server's Node version
  is unknown.

## Desired result (to-be)

- `package.json` (`"type": "module"`), `tsconfig.json` (`noEmit`, `erasableSyntaxOnly`), `src/main.ts`
  starting `src/ingest/` on `PUBLIC_PORT` (default 8101, host `127.0.0.1`) and `src/dashboard/` on
  `PRIVATE_PORT` (default 8100, host `0.0.0.0`).
- `npm start` runs `node src/main.ts`; `npm run check` runs `tsc` and `node --test`.
- Settings from env: `PUBLIC_HOST`, `PUBLIC_PORT`, `PRIVATE_PORT`, `DATA_DIR` (default `./data`).

## Acceptance criteria

- [x] `npm start` listens on both ports; `GET /healthz` answers 200 on each.
- [x] `src/ingest/` never imports from `src/dashboard/` and the other way round (only shared `src/db.ts`).
- [x] `npm run check` passes with at least one test.
- [x] `git init` with a `.gitignore` covering `data/` and `node_modules/`.

## Notes

- The server's Node version must support type stripping without a flag (≥ 23.6) and `node:sqlite`.
  Checked in [INF-2](INF-2.md).
