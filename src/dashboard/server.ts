import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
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
type Deps = { db: DatabaseSync; sites: Pick<Sites, 'names'>; staticDir?: string };

export type Summary = {
  bucket: number;
  points: { ts: number; page: number; api: number }[];
  bySite: { site: string; page: number; api: number }[];
};

export function createDashboard({ db, sites, staticDir = builtDir }: Deps) {
  const root = resolve(staticDir) + sep;
  // `:site = 'all'` keeps one statement for both views; every value is a bound parameter.
  const seriesQuery = db.prepare(`
    SELECT CAST((ts - :from) / :bucket AS INTEGER) AS i, type, COUNT(*) AS n FROM events
    WHERE ts >= :from AND ts < :to AND (:site = 'all' OR site = :site) GROUP BY i, type`);
  const bySiteQuery = db.prepare(`
    SELECT site, SUM(type = 'page') AS page, SUM(type = 'api') AS api FROM events
    WHERE ts >= :from AND ts < :to AND (:site = 'all' OR site = :site) GROUP BY site ORDER BY COUNT(*) DESC, site`);

  // One endpoint per dashboard section; DASH-2..4 add theirs here.
  const sections: Record<string, (q: Query) => unknown> = {
    '/api/summary': (q): Summary => {
      const bucket = q.to - q.from <= 2 * day ? hour : day;
      const points = Array.from({ length: Math.ceil((q.to - q.from) / bucket) }, (_, i) => ({ ts: q.from + i * bucket, page: 0, api: 0 }));
      for (const row of seriesQuery.all({ ...q, bucket }) as { i: number; type: 'page' | 'api'; n: number }[]) {
        points[row.i]![row.type] = row.n;
      }
      return { bucket, points, bySite: bySiteQuery.all(q).map(row => ({ ...row })) as Summary['bySite'] };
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
