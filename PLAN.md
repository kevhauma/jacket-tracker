# jacket — Plan & Tickets

Built from [DESIGN.md](DESIGN.md). Nothing is built yet: this folder holds only the design. The work
splits into the tracker itself (ingest + storage), the dashboard, deploying it, and wiring it into
each site.

**Priorities**

- **P0**: the tracker cannot record anything without it.
- **P1**: needed before the first site sends real traffic.
- **P2**: the dashboard views and the remaining sites.
- **P3**: only when it is needed (see the ticket).

---

## Tickets

One file per ticket in [tickets/](tickets/).

| Ticket | Priority | Area | Title | Status |
|---|---|---|---|---|
| [INF-1](tickets/INF-1.md) | P0 | Infra | Project skeleton: one process, two ports | done |
| [ING-1](tickets/ING-1.md) | P0 | Ingest | SQLite storage, sites.json and retention | done |
| [ING-2](tickets/ING-2.md) | P0 | Ingest | User agent parsing and bot detection | done |
| [ING-3](tickets/ING-3.md) | P0 | Ingest | Browser page views: `GET /s.js`, `POST /e` | done |
| [ING-4](tickets/ING-4.md) | P0 | Ingest | Server API events: `POST /e` with a bearer token | done |
| [INF-2](tickets/INF-2.md) | P1 | Infra | Deploy: systemd, Caddy, firewall | ready to deploy |
| [INT-1](tickets/INT-1.md) | P1 | Integration | Backend middleware snippets in README | done |
| [INT-2](tickets/INT-2.md) | P1 | Integration | collections: script tag + middleware | ready to deploy |
| [DASH-1](tickets/DASH-1.md) | P1 | Dashboard | Read API + dashboard shell (site picker, date range) | done |
| [DASH-2](tickets/DASH-2.md) | P2 | Dashboard | Pages and Device sections | done |
| [DASH-3](tickets/DASH-3.md) | P2 | Dashboard | API section: count, error rate, p50 / p95 | ready to deploy |
| [DASH-4](tickets/DASH-4.md) | P2 | Dashboard | Bots section | done |
| [DASH-5](tickets/DASH-5.md) | P2 | Dashboard | Redesign: heatmap, stacked sites, filters, route speeds | done |
| [INT-3](tickets/INT-3.md) | P2 | Integration | money-mosaic-vibe: script tag + middleware (hairpin NAT check) | ready to deploy |
| [INT-4](tickets/INT-4.md) | P2 | Integration | scuffed-dnd: script tag + TanStack Start middleware | ready to deploy |
| [INT-5](tickets/INT-5.md) | P2 | Integration | swap and portfolio: script tag only | ready to deploy |
| [INT-6](tickets/INT-6.md) | P3 | Integration | nye-quiz: script tag, only if it goes live | won't do |

## Order (task list)

1. - [x] [INF-1](tickets/INF-1.md) skeleton, then [ING-1](tickets/ING-1.md) storage.
2. - [x] [ING-2](tickets/ING-2.md), [ING-3](tickets/ING-3.md), [ING-4](tickets/ING-4.md): the tracker records events (check them locally against the SQLite file).
3. - [ ] [INF-2](tickets/INF-2.md) deploy, [INT-1](tickets/INT-1.md) snippets, [INT-2](tickets/INT-2.md) collections: the first site sends real traffic.
4. - [x] [DASH-1](tickets/DASH-1.md) then [DASH-2](tickets/DASH-2.md), [DASH-3](tickets/DASH-3.md), [DASH-4](tickets/DASH-4.md), [DASH-5](tickets/DASH-5.md). Until then, query the SQLite file by hand.
5. - [ ] [INT-3](tickets/INT-3.md), [INT-4](tickets/INT-4.md), [INT-5](tickets/INT-5.md): the other sites.
6. - [x] ~~[INT-6](tickets/INT-6.md) when nye-quiz goes live.~~ Won't do: nye-quiz stays on the party laptop.

Not planned (DESIGN.md § Out of v1): custom in-app events, country, unique visitors, bots that only
fetch HTML, WebSocket traffic, rollup tables, a login for the dashboard.
