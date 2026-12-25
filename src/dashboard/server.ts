import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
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
  '.woff2': 'font/woff2',
};

type Query = { site: string; from: number; to: number };
type Filters = Record<Dimension, string | null>;
type Deps = { db: DatabaseSync; sites: Pick<Sites, 'names' | 'byOrigin'>; staticDir?: string };

// What a page view can be listed and filtered by. Fixed SQL, never built from the request.
const dimensions = {
  path: 'path', referrer: 'referrer', browser: 'browser', os: 'os', device: 'device', lang: 'lang',
  screen: `screen_w || '×' || screen_h`, viewport: `viewport_w || '×' || viewport_h`,
};
export type Dimension = keyof typeof dimensions;
// What a time series can be split by, per event type.
const groups = {
  page: { site: 'site', device: 'device', browser: 'browser', os: 'os' },
  api: { site: 'site', status: `CASE WHEN status >= 500 THEN '5xx' WHEN status >= 400 THEN '4xx' ELSE 'success' END` },
};
export type EventType = keyof typeof groups;
export type Group = 'site' | 'device' | 'browser' | 'os' | 'status';

type SiteCount = { value: string; site: string; count: number };
type SiteSplit = { value: string; total: number; sites: Record<string, number> };

/** `counts[key][i]` covers `edges[i]` up to the next edge, the last one up to `to`. */
export type Series = { type: EventType; group: Group; edges: number[]; to: number; counts: Record<string, number[]> };
export type TopList = { list: Dimension; views: number; rows: SiteSplit[] };
export type Routes = {
  routes: { site: string; method: string; route: string; count: number; clientErrors: number; serverErrors: number; p50: number; p95: number }[];
};
export type Bots = {
  firstDay: string;
  lastDay: string;
  bots: { bot: string; hits: number; sites: Record<string, number>; paths: { site: string; path: string; hits: number }[] }[];
};

// `:site = 'all'` keeps one statement for both views; every value is a bound parameter.
// `+site` in GROUP BY / PARTITION BY: walking the (site, ts) index for the grouping costs a table lookup per row,
// about 8x slower than one sequential scan over a 12-month range.
const inRange = `ts >= :from AND ts < :to AND (:site = 'all' OR site = :site)`;
const inFilters = Object.entries(dimensions).map(([name, column]) => `(:${name} IS NULL OR ${column} = :${name})`).join(' AND ');
const topLimit = 20;
const maxEdges = 100;

/** Adds up the counts per value (per value and site with `perSite`), largest first, keeping each one's split by site. */
const topBySite = (rows: SiteCount[], perSite = false): SiteSplit[] => {
  const splits = new Map<string, SiteSplit>();
  for (const { value, site, count } of rows) {
    const key = perSite ? `${site} ${value}` : value;
    const split = splits.get(key) ?? { value, total: 0, sites: {} };
    split.total += count;
    split.sites[site] = (split.sites[site] ?? 0) + count;
    splits.set(key, split);
  }
  const byTotalThenKey = [...splits].sort(([keyA, a], [keyB, b]) => b.total - a.total || (keyA < keyB ? -1 : 1));
  return byTotalThenKey.slice(0, topLimit).map(([, split]) => split);
};

export function createDashboard({ db, sites, staticDir = builtDir }: Deps) {
  const root = resolve(staticDir) + sep;
  // A referrer from the event's own site is in-site navigation, not a source of visitors.
  db.function('own_referrer', { deterministic: true }, (site, referrer) =>
    Number(sites.byOrigin(URL.parse(String(referrer))?.origin ?? '') === site));
  // Counted per hour here; `series` folds the hours into the buckets the browser asked for.
  const seriesQuery = (type: EventType, column: string) => db.prepare(`
    SELECT CAST((ts - :from) / ${hour} AS INTEGER) AS hours, ${column} AS value, COUNT(*) AS count FROM events
    WHERE type = '${type}' AND ${inRange} ${type === 'page' ? `AND ${inFilters}` : ''} GROUP BY hours, value`);
  const eventTypes = Object.keys(groups) as EventType[];
  const seriesEntries = eventTypes.map(type => {
    const queries = Object.entries(groups[type]).map(([group, column]) => [group, seriesQuery(type, column)]);
    return [type, Object.fromEntries(queries)];
  });
  const seriesQueries = Object.fromEntries(seriesEntries) as Record<EventType, Partial<Record<Group, StatementSync>>>;
  const viewsQuery = db.prepare(`SELECT COUNT(*) AS views FROM events WHERE type = 'page' AND ${inRange} AND ${inFilters}`);
  const topEntries = Object.entries(dimensions).map(([list, column]) => [list, db.prepare(`
    SELECT ${column} AS value, site, COUNT(*) AS count FROM events
    WHERE type = 'page' AND ${inRange} AND ${inFilters} AND ${column} IS NOT NULL
      ${list === 'referrer' ? 'AND NOT own_referrer(site, referrer)' : ''}
    GROUP BY value, +site`)]);
  const topQueries = Object.fromEntries(topEntries) as Record<Dimension, StatementSync>;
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
  const botsQuery = db.prepare(`
    SELECT bot AS value, site, SUM(hits) AS count FROM bot_hits WHERE ${inDays} GROUP BY bot, site`);
  const botPathsQuery = db.prepare(`
    SELECT bot, site, path, hits FROM (
      SELECT bot, site, path, SUM(hits) AS hits,
        ROW_NUMBER() OVER (PARTITION BY bot ORDER BY SUM(hits) DESC, site, path) AS rank
      FROM bot_hits WHERE ${inDays} GROUP BY bot, site, path)
    WHERE rank <= 10 ORDER BY rank`);

  const series = (query: Query, params: URLSearchParams): Series | string => {
    const type = params.get('type') as EventType;
    const group = params.get('group') as Group;
    if (!Object.hasOwn(groups, type)) return 'type must be page or api';
    const statement = Object.hasOwn(groups[type], group) ? seriesQueries[type][group] : undefined;
    if (!statement) return `cannot group ${type} by "${group}"`;
    const edges = (params.get('edges') ?? '').split(',').map(Number);
    const isAscending = edges.every((edge, i) => Number.isSafeInteger(edge) && edge < query.to && (i === 0 || edge > edges[i - 1]!));
    if (!isAscending || edges[0] !== query.from || edges.length > maxEdges) {
      return `edges must be at most ${maxEdges} ascending epoch milliseconds, from \`from\` to before \`to\``;
    }
    const filters = parseFilters(params);
    const rows = statement.all(type === 'page' ? { ...query, ...filters } : query) as { hours: number; value: string; count: number }[];
    const counts: Series['counts'] = {};
    for (const { hours, value, count } of rows) {
      const start = query.from + hours * hour;
      const bucket = edges.findLastIndex(edge => edge <= start);
      const buckets = (counts[value] ??= edges.map(() => 0));
      buckets[bucket]! += count;
    }
    return { type, group, edges, to: query.to, counts };
  };

  const topList = (query: Query, params: URLSearchParams): TopList | string => {
    const list = params.get('list') as Dimension;
    if (!Object.hasOwn(dimensions, list)) return `unknown list "${list}"`;
    const filters = parseFilters(params);
    const views = viewsQuery.get({ ...query, ...filters })!.views as number;
    const counts = topQueries[list].all({ ...query, ...filters }) as SiteCount[];
    return { list, views, rows: topBySite(counts, list === 'path') };
  };

  const bots = (query: Query): Bots => {
    const days = { site: query.site, firstDay: utcDay(query.from), lastDay: utcDay(query.to - 1) };
    const pathRows = botPathsQuery.all(days) as { bot: string; site: string; path: string; hits: number }[];
    const pathsByBot = Object.groupBy(pathRows, row => row.bot);
    const counts = botsQuery.all(days) as SiteCount[];
    return {
      firstDay: days.firstDay,
      lastDay: days.lastDay,
      bots: topBySite(counts).map(({ value, total, sites }) => ({
        bot: value, hits: total, sites, paths: pathsByBot[value]!.map(({ site, path, hits }) => ({ site, path, hits })),
      })),
    };
  };

  // One endpoint per kind of dashboard section; a returned string is a bad request.
  const sections: Record<string, (query: Query, params: URLSearchParams) => unknown> = {
    '/api/series': series,
    '/api/top': topList,
    '/api/routes': (query): Routes => ({ routes: routesQuery.all(query) as Routes['routes'] }),
    '/api/bots': bots,
  };

  const parseFilters = (params: URLSearchParams): Filters => {
    const filters = Object.keys(dimensions).map(name => [name, params.get(name)]);
    return Object.fromEntries(filters) as Filters;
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
      const result = section(query, url.searchParams);
      if (typeof result === 'string') return json(res, 400, { error: result });
      json(res, 200, result);
    } catch (error) {
      console.error(error);
      res.writeHead(500).end();
    }
  };
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}
