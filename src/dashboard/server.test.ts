import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../db.ts';
import { createDashboard, type Bots, type Device, type Pages, type Routes, type Summary } from './server.ts';

const hour = 3_600_000;
const from = Date.UTC(2026, 11, 1);

async function start(staticDir = mkdtempSync(join(tmpdir(), 'jacket-dist-'))) {
  const db = openDb(':memory:');
  const origins: Record<string, string> = { 'https://a.test': 'a', 'https://b.test': 'b' };
  const server = createServer(createDashboard({ db, sites: { names: ['a', 'b'], byOrigin: o => origins[o] }, staticDir }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const insert = db.prepare('INSERT INTO events (ts, site, type) VALUES (?, ?, ?)');
  const insertView = db.prepare(`
    INSERT INTO events (ts, site, type, path, referrer, screen_w, screen_h, viewport_w, viewport_h, lang, browser, os, device)
    VALUES (:ts, :site, 'page', :path, :referrer, :sw, :sh, :vw, :vh, :lang, :browser, :os, :device)`);
  type View = { referrer: string | null; sw: number | null } & Record<'sh' | 'vw' | 'vh', number> & Record<'lang' | 'browser' | 'os' | 'device', string>;
  const view: View = { referrer: null, sw: 1920, sh: 1080, vw: 1200, vh: 800, lang: 'en', browser: 'Chrome', os: 'Windows', device: 'desktop' };
  const insertCall = db.prepare(`INSERT INTO events (ts, site, type, path, method, status, duration_ms) VALUES (?, ?, 'api', ?, ?, ?, ?)`);
  const get = async <T>(path: string) => (await (await fetch(`${base}${path}`)).json()) as T;
  return {
    base, db, get,
    add: (ts: number, site: string, type: string) => insert.run(ts, site, type),
    addCall: (site: string, method: string, route: string, status: number, durationMs: number, ts = from) =>
      insertCall.run(ts, site, route, method, status, durationMs),
    addView: (row: { ts: number; site: string; path: string } & Partial<View>) => insertView.run({ ...view, ...row }),
  };
}

test('GET /api/sites lists the sites from sites.json', async () => {
  const { base } = await start();
  assert.deepEqual(await (await fetch(`${base}/api/sites`)).json(), ['a', 'b']);
});

test('a bad site, from or to is a 400 and runs no query', async () => {
  const { base } = await start();
  for (const query of [
    'site=a', // no range
    `site=a&from=x&to=${from}`,
    `site=a&from=${from}&to=${from}`, // empty range
    `site=a&from=${from};DROP TABLE events&to=${from + hour}`,
    `site=a&from=-1&to=${from}`,
    `site=a&from=0&to=${401 * 24 * hour}`, // over 400 days
    `site=nope&from=${from}&to=${from + hour}`,
    `site='all' OR 1=1&from=${from}&to=${from + hour}`,
  ]) {
    const res = await fetch(`${base}/api/summary?${query}`);
    assert.equal(res.status, 400, query);
    assert.ok(((await res.json()) as { error: string }).error, query);
  }
  assert.equal((await fetch(`${base}/api/summary?site=all&from=${from}&to=${from + hour}`)).status, 200);
});

test('empty data is an all-zero series, not an error', async () => {
  const { base } = await start();
  const summary = (await (await fetch(`${base}/api/summary?site=all&from=${from}&to=${from + 24 * hour}`)).json()) as Summary;
  assert.equal(summary.bucket, hour);
  assert.equal(summary.points.length, 24);
  assert.ok(summary.points.every(p => p.page === 0 && p.api === 0));
  assert.deepEqual(summary.bySite, []);
});

test('counts land in hourly buckets for a day and daily ones beyond; site filters', async () => {
  const { base, add } = await start();
  add(from, 'a', 'page');
  add(from + 1, 'a', 'page');
  add(from + 3 * hour, 'a', 'api');
  add(from + 3 * hour, 'b', 'page');
  add(from - 1, 'a', 'page'); // before the range
  add(from + 30 * 24 * hour, 'a', 'page'); // at `to`: excluded
  const get = async (query: string) => (await (await fetch(`${base}/api/summary?${query}`)).json()) as Summary;

  const all = await get(`site=all&from=${from}&to=${from + 24 * hour}`);
  assert.deepEqual(all.points[0], { ts: from, page: 2, api: 0 });
  assert.deepEqual(all.points[3], { ts: from + 3 * hour, page: 1, api: 1 });
  assert.deepEqual(all.bySite, [{ site: 'a', page: 2, api: 1 }, { site: 'b', page: 1, api: 0 }]);

  const month = await get(`site=a&from=${from}&to=${from + 30 * 24 * hour}`);
  assert.equal(month.bucket, 24 * hour);
  assert.equal(month.points.length, 30);
  assert.deepEqual(month.points[0], { ts: from, page: 2, api: 1 });
  assert.deepEqual(month.bySite, [{ site: 'a', page: 2, api: 1 }]);
});

test('serves the built dashboard and nothing outside it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jacket-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'x');
  writeFileSync(join(dir, '..', 'secret.txt'), 'no');
  const { base } = await start(dir);
  const index = await fetch(`${base}/?site=a&range=7d`);
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('content-type'), 'text/html; charset=utf-8');
  const script = await fetch(`${base}/assets/app.js`);
  assert.equal(script.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await fetch(`${base}/../secret.txt`)).status, 404);
  assert.equal((await fetch(`${base}/%2e%2e/secret.txt`)).status, 404);
  assert.equal((await fetch(`${base}/missing.js`)).status, 404);
  assert.equal((await fetch(`${base}/api/nope`)).status, 404);
  assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 404);
});

test('an unbuilt dashboard says how to build it', async () => {
  const { base } = await start();
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /npm run build/);
});

test('pages: top pages and referrers match hand-written SQL; own-site referrers are hidden', async () => {
  const { db, get, addView } = await start();
  addView({ ts: from, site: 'a', path: '/', referrer: 'https://news.test/item' });
  addView({ ts: from + 1, site: 'a', path: '/', referrer: 'https://a.test/other' }); // own site: hidden
  addView({ ts: from + 2, site: 'a', path: '/x', referrer: 'https://b.test/' }); // another of my sites: kept
  addView({ ts: from + 3, site: 'b', path: '/', referrer: 'https://news.test/item' });
  addView({ ts: from + 4, site: 'b', path: '/', referrer: 'https://b.test/' }); // own site: hidden
  addView({ ts: from - 1, site: 'a', path: '/old' }); // before the range

  const range = `from=${from}&to=${from + 24 * hour}`;
  const all = await get<Pages>(`/api/pages?site=all&${range}`);
  const bySql = db.prepare(`SELECT site, path, COUNT(*) AS views FROM events WHERE type = 'page' AND ts >= ? AND ts < ?
    GROUP BY site, path ORDER BY views DESC, site, path`).all(from, from + 24 * hour);
  assert.deepEqual(all.pages, bySql.map(row => ({ ...row })));
  assert.deepEqual(all.pages, [{ site: 'a', path: '/', views: 2 }, { site: 'b', path: '/', views: 2 }, { site: 'a', path: '/x', views: 1 }]);
  assert.deepEqual(all.referrers, [{ referrer: 'https://news.test/item', views: 2 }, { referrer: 'https://b.test/', views: 1 }]);
  assert.equal(all.points[0]!.page, 5);
  assert.equal(all.points.length, 24);
  assert.ok(all.points.slice(1).every(p => p.page === 0), 'empty buckets are 0, not gaps');

  const a = await get<Pages>(`/api/pages?site=a&${range}`);
  assert.deepEqual(a.pages, [{ site: 'a', path: '/', views: 2 }, { site: 'a', path: '/x', views: 1 }]);
  assert.deepEqual(a.referrers, [{ referrer: 'https://b.test/', views: 1 }, { referrer: 'https://news.test/item', views: 1 }]);
});

test('device: each list counts page views only, top first, with the total for shares', async () => {
  const { get, add, addView } = await start();
  addView({ ts: from, site: 'a', path: '/' });
  addView({ ts: from, site: 'a', path: '/' });
  addView({ ts: from, site: 'b', path: '/', browser: 'Firefox', os: 'Linux', sw: 390, sh: 844, vw: 390, vh: 700, lang: 'nl-BE', device: 'mobile' });
  addView({ ts: from, site: 'b', path: '/', browser: 'Firefox', sw: null }); // no screen size: left out of that list
  add(from, 'a', 'api'); // not a page view

  const device = await get<Device>(`/api/device?site=all&from=${from}&to=${from + hour}`);
  assert.equal(device.views, 4);
  assert.deepEqual(device.browser, [{ value: 'Chrome', views: 2 }, { value: 'Firefox', views: 2 }]);
  assert.deepEqual(device.os, [{ value: 'Windows', views: 3 }, { value: 'Linux', views: 1 }]);
  assert.deepEqual(device.device, [{ value: 'desktop', views: 3 }, { value: 'mobile', views: 1 }]);
  assert.deepEqual(device.screen, [{ value: '1920×1080', views: 2 }, { value: '390×844', views: 1 }]);
  assert.deepEqual(device.viewport, [{ value: '1200×800', views: 3 }, { value: '390×700', views: 1 }]);
  assert.deepEqual(device.lang, [{ value: 'en', views: 3 }, { value: 'nl-BE', views: 1 }]);

  const empty = await get<Device>(`/api/device?site=a&from=${from + hour}&to=${from + 2 * hour}`);
  assert.equal(empty.views, 0);
  assert.deepEqual(empty.browser, []);
});

test('routes: count, 4xx and 5xx apart, p50 / p95 by nearest rank', async () => {
  const { get, addCall } = await start();
  // Durations 1..100 in a shuffled order; statuses 1..10 are 3xx (success), 11..15 are 4xx, 16..17 are 5xx.
  for (const d of Array.from({ length: 100 }, (_, i) => ((i * 37) % 100) + 1)) {
    addCall('a', 'GET', '/api/items/:id', d <= 10 ? 304 : d <= 15 ? 404 : d <= 17 ? 500 : 200, d);
  }
  addCall('a', 'POST', '/api/items/:id', 201, 7); // another method: its own row
  addCall('b', 'GET', '/api/items/:id', 200, 3); // another site: its own row
  addCall('a', 'GET', '/api/items/:id', 200, 1, from - 1); // before the range

  const range = `from=${from}&to=${from + hour}`;
  const all = await get<Routes>(`/api/routes?site=all&${range}`);
  assert.deepEqual(all.routes, [
    { site: 'a', method: 'GET', route: '/api/items/:id', count: 100, clientErrors: 5, serverErrors: 2, p50: 50, p95: 95 },
    { site: 'a', method: 'POST', route: '/api/items/:id', count: 1, clientErrors: 0, serverErrors: 0, p50: 7, p95: 7 },
    { site: 'b', method: 'GET', route: '/api/items/:id', count: 1, clientErrors: 0, serverErrors: 0, p50: 3, p95: 3 },
  ]);
  assert.equal(all.points[0]!.api, 102);

  const b = await get<Routes>(`/api/routes?site=b&${range}`);
  assert.deepEqual(b.routes.map(r => r.site), ['b']);
  assert.deepEqual((await get<Routes>(`/api/routes?site=a&from=${from + hour}&to=${from + 2 * hour}`)).routes, []);
});

test('bots: sums match bot_hits for the days the range touches; each bot has its top paths', async () => {
  const { db, get } = await start();
  const hit = db.prepare('INSERT INTO bot_hits (day, site, bot, path, hits) VALUES (?, ?, ?, ?, ?)');
  hit.run('2026-12-01', 'a', 'Googlebot', '/', 5);
  hit.run('2026-12-02', 'a', 'Googlebot', '/', 2);
  hit.run('2026-12-02', 'a', 'Googlebot', '/x', 4);
  hit.run('2026-12-02', 'b', 'Googlebot', '/', 1);
  hit.run('2026-12-01', 'b', 'GPTBot', '/blog', 3);
  hit.run('2026-11-30', 'a', 'Googlebot', '/', 100); // the day before the range
  hit.run('2026-12-03', 'a', 'GPTBot', '/', 100); // the day `to` falls on, when `to` is midnight: excluded

  const all = await get<Bots>(`/api/bots?site=all&from=${from}&to=${from + 48 * hour}`);
  const bySql = db.prepare(`SELECT bot, SUM(hits) AS hits FROM bot_hits WHERE day BETWEEN '2026-12-01' AND '2026-12-02'
    GROUP BY bot ORDER BY hits DESC`).all();
  assert.deepEqual(all.bots.map(({ bot, hits }) => ({ bot, hits })), bySql.map(row => ({ ...row })));
  assert.deepEqual(all, {
    firstDay: '2026-12-01',
    lastDay: '2026-12-02',
    bots: [
      { bot: 'Googlebot', hits: 12, paths: [{ site: 'a', path: '/', hits: 7 }, { site: 'a', path: '/x', hits: 4 }, { site: 'b', path: '/', hits: 1 }] },
      { bot: 'GPTBot', hits: 3, paths: [{ site: 'b', path: '/blog', hits: 3 }] },
    ],
  });

  // A range inside one day still reads that whole day.
  const b = await get<Bots>(`/api/bots?site=b&from=${from + 25 * hour}&to=${from + 26 * hour}`);
  assert.deepEqual(b.bots, [{ bot: 'Googlebot', hits: 1, paths: [{ site: 'b', path: '/', hits: 1 }] }]);
  assert.deepEqual((await get<Bots>(`/api/bots?site=a&from=${from + 72 * hour}&to=${from + 96 * hour}`)).bots, []);
});
