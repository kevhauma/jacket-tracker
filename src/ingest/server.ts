import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { day } from '../db.ts';
import type { Sites } from '../sites.ts';
import { parseUa } from './ua.ts';

const script = readFileSync(new URL('./s.js', import.meta.url));
const bodyLimit = 16 * 1024;
const viewsPerMinute = 60;
const maxText = 1024;

type Deps = { db: DatabaseSync; sites: Sites; now?: () => number };
type Handler = (req: IncomingMessage, res: ServerResponse) => void;

export function createIngest({ db, sites, now = Date.now }: Deps): Handler {
  const insertEvent = db.prepare(`
    INSERT INTO events (ts, site, type, path, referrer, screen_w, screen_h, viewport_w, viewport_h, lang,
                        ua, browser, browser_version, os, device, method, status, duration_ms)
    VALUES (:ts, :site, :type, :path, :referrer, :screen_w, :screen_h, :viewport_w, :viewport_h, :lang,
            :ua, :browser, :browser_version, :os, :device, :method, :status, :duration_ms)`);
  const blank = {
    referrer: null, screen_w: null, screen_h: null, viewport_w: null, viewport_h: null, lang: null,
    ua: null, browser: null, browser_version: null, os: null, device: null, method: null, status: null, duration_ms: null,
  };
  const insertBotHit = db.prepare(`
    INSERT INTO bot_hits (day, site, bot, path, hits) VALUES (?, ?, ?, ?, 1)
    ON CONFLICT (day, site, bot, path) DO UPDATE SET hits = hits + 1`);
  const allow = rateLimiter(viewsPerMinute, now);

  async function pageView(req: IncomingMessage, res: ServerResponse) {
    const site = sites.byOrigin(req.headers.origin ?? '');
    if (!site) return send(res, 204); // unknown, localhost or missing origin: dropped
    const body = await readBody(req);
    if (body === undefined) return send(res, 413);
    if (!allow(clientIp(req))) return send(res, 429);
    const view = parsePageView(body);
    if (!view) return send(res, 400);
    const ts = now();
    const ua = (req.headers['user-agent'] ?? '').slice(0, maxText);
    const parsed = parseUa(ua);
    if ('bot' in parsed) insertBotHit.run(day(ts), site, parsed.bot, view.path);
    else {
      insertEvent.run({
        ...blank, ...view, ts, site, type: 'page', ua,
        browser: parsed.browser, browser_version: parsed.browserVersion, os: parsed.os, device: parsed.device,
      });
    }
    send(res, 204);
  }

  async function apiEvents(req: IncomingMessage, res: ServerResponse, authorization: string) {
    const site = sites.byToken(/^Bearer (.+)$/.exec(authorization)?.[1] ?? '');
    if (!site) return send(res, 401);
    const body = await readBody(req);
    if (body === undefined) return send(res, 413);
    const entries = parseApiBatch(body);
    if (!entries) return send(res, 400);
    db.exec('BEGIN');
    try {
      for (const e of entries) {
        const parsed = parseUa(e.ua);
        if ('bot' in parsed) insertBotHit.run(day(e.ts), site, parsed.bot, e.route);
        else {
          insertEvent.run({
            ...blank, ts: e.ts, site, type: 'api', path: e.route,
            method: e.method, status: e.status, duration_ms: e.durationMs,
          });
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    send(res, 204);
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === '/s.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' });
      return res.end(script);
    }
    if (req.method === 'GET' && path === '/healthz') return send(res, 200);
    if (req.method !== 'POST' || path !== '/e') return send(res, 404);
    const { authorization } = req.headers;
    return authorization === undefined ? pageView(req, res) : apiEvents(req, res, authorization);
  }

  return (req, res) => {
    route(req, res).catch(error => {
      console.error(error);
      if (!res.headersSent) send(res, 500);
    });
  };
}

function send(res: ServerResponse, status: number) {
  res.writeHead(status).end();
}

/** The body as text, or undefined when it is over the limit. */
async function readBody(req: IncomingMessage): Promise<string | undefined> {
  if (Number(req.headers['content-length']) > bodyLimit) return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  // Keep draining past the limit (without storing) so the 413 can still be written to the socket.
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= bodyLimit) chunks.push(chunk);
  }
  return size > bodyLimit ? undefined : Buffer.concat(chunks).toString('utf8');
}

// Caddy sets X-Forwarded-For; the public port only listens behind it. The IP is never stored.
function clientIp(req: IncomingMessage): string {
  return String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() || (req.socket.remoteAddress ?? '');
}

function rateLimiter(limit: number, now: () => number) {
  let minute = -1;
  const counts = new Map<string, number>();
  return (key: string) => {
    const current = Math.floor(now() / 60_000);
    if (current !== minute) {
      minute = current;
      counts.clear();
    }
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return n <= limit;
  };
}

const stripQuery = (path: string) => path.split(/[?#]/)[0]!.slice(0, maxText);

const idSegment = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

export const normaliseRoute = (route: string) =>
  stripQuery(route).split('/').map(segment => (idSegment.test(segment) ? ':id' : segment)).join('/');

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const size = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 100_000 ? (value as number) : null;

function referrer(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? (url.origin + url.pathname).slice(0, maxText) : null;
  } catch {
    return null;
  }
}

function parsePageView(body: string) {
  const v = parseJson(body);
  if (!isRecord(v) || typeof v.path !== 'string' || !v.path.startsWith('/')) return undefined;
  return {
    path: stripQuery(v.path),
    referrer: referrer(v.referrer),
    screen_w: size(v.sw),
    screen_h: size(v.sh),
    viewport_w: size(v.vw),
    viewport_h: size(v.vh),
    lang: typeof v.lang === 'string' ? v.lang.slice(0, 35) : null,
  };
}

type ApiEvent = { ts: number; method: string; route: string; status: number; durationMs: number; ua: string };

/** The batch, or undefined when any entry is malformed (the whole batch is rejected). */
function parseApiBatch(body: string): ApiEvent[] | undefined {
  const batch = parseJson(body);
  if (!Array.isArray(batch)) return undefined;
  const entries = batch.map((e: unknown) => {
    if (
      !isRecord(e) ||
      !Number.isInteger(e.ts) || (e.ts as number) <= 0 ||
      typeof e.method !== 'string' || !/^[A-Za-z]{1,10}$/.test(e.method) ||
      typeof e.route !== 'string' || !e.route.startsWith('/') ||
      !Number.isInteger(e.status) || (e.status as number) < 100 || (e.status as number) > 599 ||
      typeof e.durationMs !== 'number' || !Number.isFinite(e.durationMs) || e.durationMs < 0 ||
      (e.ua !== undefined && typeof e.ua !== 'string')
    ) return undefined;
    return {
      ts: e.ts as number,
      method: e.method.toUpperCase(),
      route: normaliseRoute(e.route),
      status: e.status as number,
      durationMs: Math.round(e.durationMs),
      ua: ((e.ua as string | undefined) ?? '').slice(0, maxText),
    };
  });
  return entries.every(e => e !== undefined) ? entries : undefined;
}
