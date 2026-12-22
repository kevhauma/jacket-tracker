import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { day as utcDay } from '../db.ts';
import type { Sites } from '../sites.ts';

const hour = 3_600_000;
const day = 24 * hour;
const maxRange = 400 * day;
const builtDir = fileURLToPath(new URL('../../dashboard/dist/', import.meta.url));
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

type Query = { site: string; from: number; to: number };
type Deps = { db: DatabaseSync; sites: Pick<Sites, 'names' | 'byOrigin'>; staticDir?: string };

type Series = { bucket: number; points: { ts: number; page: number; api: number }[] };
type Top = { value: string; views: number }[];

export type Summary = Series & { bySite: { site: string; page: number; api: number }[] };
export type Pages = Series & {
  pages: { site: string; path: string; views: number }[];
  referrers: { referrer: string; views: number }[];
};
export type Routes = Series & {
  routes: { site: string; method: string; route: string; count: number; clientErrors: number; serverErrors: number; p50: number; p95: number }[];
};
export type Bots = {
  firstDay: string;
  lastDay: string;
  bots: { bot: string; hits: number; paths: { site: string; path: string; hits: number }[] }[];
};
const deviceLists = ['browser', 'os', 'device', 'screen', 'viewport', 'lang'] as const;
export type Device = { views: number } & Record<(typeof deviceLists)[number], Top>;

// `:site = 'all'` keeps one statement for both views; every value is a bound parameter.
// `+site` in GROUP BY / PARTITION BY: walking the (site, ts) index for the grouping costs a table lookup per row,
// about 8x slower than one sequential scan over a 12-month range.
const inRange = `ts >= :from AND ts < :to AND (:site = 'all' OR site = :site)`;
// Fixed SQL per device list, never built from the request.
const deviceColumns: Record<(typeof deviceLists)[number], string> = {
  browser: 'browser', os: 'os', device: 'device', lang: 'lang',
  screen: `screen_w || '×' || screen_h`, viewport: `viewport_w || '×' || viewport_h`,
};

export function createDashboard({ db, sites, staticDir = builtDir }: Deps) {
  const root = resolve(staticDir) + sep;
  // A referrer from the event's own site is in-site navigation, not a source of visitors.
  db.function('own_referrer', { deterministic: true }, (site, referrer) =>
    Number(sites.byOrigin(URL.parse(String(referrer))?.origin ?? '') === site));
  const seriesQuery = db.prepare(`
    SELECT CAST((ts - :from) / :bucket AS INTEGER) AS i, type, COUNT(*) AS n FROM events
    WHERE ${inRange} GROUP BY i, type`);
  const bySiteQuery = db.prepare(`
    SELECT site, SUM(type = 'page') AS page, SUM(type = 'api') AS api FROM events
    WHERE ${inRange} GROUP BY +site ORDER BY COUNT(*) DESC, site`);
  const topPagesQuery = db.prepare(`
    SELECT site, path, COUNT(*) AS views FROM events WHERE type = 'page' AND ${inRange}
    GROUP BY +site, path ORDER BY views DESC, site, path LIMIT 20`);
  const topReferrersQuery = db.prepare(`
    SELECT referrer, COUNT(*) AS views FROM events
    WHERE type = 'page' AND ${inRange} AND referrer IS NOT NULL AND NOT own_referrer(site, referrer)
    GROUP BY referrer ORDER BY views DESC, referrer LIMIT 20`);
  const viewsQuery = db.prepare(`SELECT COUNT(*) AS views FROM events WHERE type = 'page' AND ${inRange}`);
  const deviceQueries = deviceLists.map(list => [list, db.prepare(`
    SELECT ${deviceColumns[list]} AS value, COUNT(*) AS views FROM events
    WHERE type = 'page' AND ${inRange} AND ${deviceColumns[list]} IS NOT NULL
    GROUP BY value ORDER BY views DESC, value LIMIT 10`)] as const);
  // SQLite has no percentile function: nearest rank, the row at ceil(p × count) in duration order.
  const routesQuery = db.prepare(`
    WITH ranked AS (
      SELECT site, method, path AS route, status, duration_ms,
        ROW_NUMBER() OVER (PARTITION BY +site, method, path ORDER BY duration_ms) AS rank,
        COUNT(*) OVER (PARTITION BY +site, method, path) AS n
      FROM events WHERE type = 'api' AND ${inRange})
    SELECT site, method, route, COUNT(*) AS count,
      SUM(status BETWEEN 400 AND 499) AS clientErrors, SUM(status >= 500) AS serverErrors,
      MAX(CASE WHEN rank = (50 * n + 99) / 100 THEN duration_ms END) AS p50,
      MAX(CASE WHEN rank = (95 * n + 99) / 100 THEN duration_ms END) AS p95
    FROM ranked GROUP BY site, method, route ORDER BY count DESC, site, route, method LIMIT 100`);
  // bot_hits holds daily counts (UTC days), never raw rows: a range covers every day it touches.
  const inDays = `day BETWEEN :firstDay AND :lastDay AND (:site = 'all' OR site = :site)`;
  const topBotsQuery = db.prepare(`
    SELECT bot, SUM(hits) AS hits FROM bot_hits WHERE ${inDays} GROUP BY bot ORDER BY hits DESC, bot LIMIT 20`);
  const botPathsQuery = db.prepare(`
    SELECT bot, site, path, hits FROM (
      SELECT bot, site, path, SUM(hits) AS hits,
        ROW_NUMBER() OVER (PARTITION BY bot ORDER BY SUM(hits) DESC, site, path) AS rank
      FROM bot_hits WHERE ${inDays} GROUP BY bot, site, path)
    WHERE rank <= 10 ORDER BY rank`);

  /** Counts per bucket, hourly up to 2 days and daily beyond; empty buckets are 0. */
  function series(q: Query): Series {
    const bucket = q.to - q.from <= 2 * day ? hour : day;
    const points = Array.from({ length: Math.ceil((q.to - q.from) / bucket) }, (_, i) => ({ ts: q.from + i * bucket, page: 0, api: 0 }));
    for (const row of seriesQuery.all({ ...q, bucket }) as { i: number; type: 'page' | 'api'; n: number }[]) {
      points[row.i]![row.type] = row.n;
    }
    return { bucket, points };
  }

  // One endpoint per dashboard section.
  const sections: Record<string, (q: Query) => unknown> = {
    '/api/summary': (q): Summary => ({ ...series(q), bySite: bySiteQuery.all(q) as Summary['bySite'] }),
    '/api/pages': (q): Pages => ({
      ...series(q),
      pages: topPagesQuery.all(q) as Pages['pages'],
      referrers: topReferrersQuery.all(q) as Pages['referrers'],
    }),
    '/api/device': (q): Device => ({
      views: viewsQuery.get(q)!.views as number,
      ...(Object.fromEntries(deviceQueries.map(([list, query]) => [list, query.all(q)])) as Record<(typeof deviceLists)[number], Top>),
    }),
    '/api/routes': (q): Routes => ({ ...series(q), routes: routesQuery.all(q) as Routes['routes'] }),
    '/api/bots': (q): Bots => {
      const days = { site: q.site, firstDay: utcDay(q.from), lastDay: utcDay(q.to - 1) };
      const paths = Object.groupBy(botPathsQuery.all(days) as (Bots['bots'][number]['paths'][number] & { bot: string })[], row => row.bot);
      const bots = (topBotsQuery.all(days) as { bot: string; hits: number }[])
        .map(({ bot, hits }) => ({ bot, hits, paths: paths[bot]!.map(({ site, path, hits }) => ({ site, path, hits })) }));
      return { firstDay: days.firstDay, lastDay: days.lastDay, bots };
    },
  };

  function parseQuery(params: URLSearchParams): Query | string {
    const site = params.get('site') ?? 'all';
    const [from, to] = ['from', 'to'].map(key => params.get(key) ?? '');
    if (site !== 'all' && !sites.names.includes(site)) return `unknown site "${site}"`;
    if (!/^\d{1,15}$/.test(from!) || !/^\d{1,15}$/.test(to!)) return 'from and to must be epoch milliseconds';
    if (Number(from) >= Number(to)) return 'from must be before to';
    if (Number(to) - Number(from) > maxRange) return 'range is longer than 400 days';
    return { site, from: Number(from), to: Number(to) };
  }

  async function serveFile(path: string, res: ServerResponse) {
    const file = resolve(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root)) return res.writeHead(404).end();
    try {
      const body = await readFile(file);
      const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      res.writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'application/octet-stream', 'cache-control': cache }).end(body);
    } catch {
      if (path === '/') res.writeHead(503, { 'content-type': 'text/plain' }).end('Dashboard not built: run npm run build');
      else res.writeHead(404).end();
    }
  }

  return (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://dashboard');
    if (req.method !== 'GET') return res.writeHead(404).end();
    if (url.pathname === '/healthz') return res.writeHead(200).end();
    if (url.pathname === '/api/sites') return json(res, 200, sites.names);
    const section = sections[url.pathname];
    if (!section) {
      if (url.pathname.startsWith('/api/')) return res.writeHead(404).end();
      return void serveFile(url.pathname, res);
    }
    const query = parseQuery(url.searchParams);
    if (typeof query === 'string') return json(res, 400, { error: query });
    try {
      json(res, 200, section(query));
    } catch (error) {
      console.error(error);
      res.writeHead(500).end();
    }
  };
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}
