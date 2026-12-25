import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../db.ts';
import { createDashboard, type Bots, type Routes, type Series, type TopList } from './server.ts';

const hour = 3_600_000;
const day = 24 * hour;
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
  /** Asks for buckets of `bucket` ms, the way the browser does. */
  const getSeries = (query: string, bucket: number, to: number) => {
    const edges = Array.from({ length: Math.ceil((to - from) / bucket) }, (_, i) => from + i * bucket);
    return get<Series>(`/api/series?${query}&from=${from}&to=${to}&edges=${edges}`);
  };
  return {
    base, db, get, getSeries,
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
    const res = await fetch(`${base}/api/routes?${query}`);
    assert.equal(res.status, 400, query);
    assert.ok(((await res.json()) as { error: string }).error, query);
  }
  assert.equal((await fetch(`${base}/api/routes?site=all&from=${from}&to=${from + hour}`)).status, 200);
});

test('a bad type, group, list or edges is a 400', async () => {
  const { base } = await start();
  const range = `site=a&from=${from}&to=${from + day}`;
  const tooMany = Array.from({ length: 101 }, (_, i) => from + i);
  for (const path of [
    `series?${range}&type=bot&group=site&edges=${from}`,
    `series?${range}&type=page&group=status&edges=${from}`, // page views have no status
    `series?${range}&type=page&group=path;DROP&edges=${from}`,
    `series?${range}&type=page&group=site`, // no edges
    `series?${range}&type=page&group=site&edges=${from},x`,
    `series?${range}&type=page&group=site&edges=${from + 1}`, // does not start at `from`
    `series?${range}&type=page&group=site&edges=${from},${from + day}`, // starts at `to`
    `series?${range}&type=page&group=site&edges=${from},${from + 2},${from + 1}`,
    `series?${range}&type=page&group=site&edges=${tooMany}`,
    `top?${range}&list=ua`,
    `top?${range}`,
  ]) {
    const res = await fetch(`${base}/api/${path}`);
    assert.equal(res.status, 400, path);
    assert.ok(((await res.json()) as { error: string }).error, path);
  }
});

test('series: counts land in the asked buckets, split by site; type and site filter', async () => {
  const { add, getSeries } = await start();
  add(from, 'a', 'page');
  add(from + 1, 'a', 'page');
  add(from + 3 * hour, 'a', 'api');
  add(from + 3 * hour, 'b', 'page');
  add(from - 1, 'a', 'page'); // before the range
  add(from + 30 * day, 'a', 'page'); // at `to`: excluded

  const hourly = await getSeries('site=all&type=page&group=site', hour, from + day);
  assert.equal(hourly.edges.length, 24);
  assert.deepEqual(Object.keys(hourly.counts), ['a', 'b']);
  assert.deepEqual(hourly.counts.a!.slice(0, 4), [2, 0, 0, 0]);
  assert.deepEqual(hourly.counts.b!.slice(0, 5), [0, 0, 0, 1, 0]);

  const daily = await getSeries('site=a&type=page&group=site', day, from + 30 * day);
  assert.deepEqual(daily.counts, { a: [2, ...Array<number>(29).fill(0)] });
  assert.deepEqual((await getSeries('site=b&type=api&group=site', day, from + day)).counts, {});
});

test('series: buckets of unequal length, as on the days the clock changes', async () => {
  const { add, get } = await start();
  const edges = [from, from + 23 * hour, from + 48 * hour];
  add(from + 23 * hour - 1, 'a', 'page');
  add(from + 23 * hour, 'a', 'page');
  add(from + 48 * hour - 1, 'a', 'page');
  add(from + 50 * hour, 'a', 'page');
  const series = await get<Series>(`/api/series?site=a&type=page&group=site&from=${from}&to=${from + 72 * hour}&edges=${edges}`);
  assert.deepEqual(series.counts, { a: [1, 2, 1] });
});

test('series: API calls by status, 3xx counts as success', async () => {
  const { addCall, getSeries } = await start();
  for (const status of [200, 304, 404, 500, 503]) addCall('a', 'GET', '/x', status, 1);
  const series = await getSeries('site=all&type=api&group=status', hour, from + hour);
  assert.deepEqual(series.counts, { '4xx': [1], '5xx': [2], success: [2] });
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

test('top: pages are listed per site, referrers summed across sites with their split; own-site referrers are hidden', async () => {
  const { db, get, addView } = await start();
  addView({ ts: from, site: 'a', path: '/', referrer: 'https://news.test/item' });
  addView({ ts: from + 1, site: 'a', path: '/', referrer: 'https://a.test/other' }); // own site: hidden
  addView({ ts: from + 2, site: 'a', path: '/x', referrer: 'https://b.test/' }); // another of my sites: kept
  addView({ ts: from + 3, site: 'b', path: '/', referrer: 'https://news.test/item' });
  addView({ ts: from + 4, site: 'b', path: '/', referrer: 'https://b.test/' }); // own site: hidden
  addView({ ts: from - 1, site: 'a', path: '/old' }); // before the range

  const range = `from=${from}&to=${from + day}`;
  const pages = await get<TopList>(`/api/top?site=all&list=path&${range}`);
  const bySql = db.prepare(`SELECT site, path, COUNT(*) AS views FROM events WHERE type = 'page' AND ts >= ? AND ts < ?
    GROUP BY site, path ORDER BY views DESC, site, path`).all(from, from + day);
  assert.equal(pages.views, 5);
  assert.deepEqual(pages.rows, bySql.map(row => ({ value: row.path, total: row.views, sites: { [String(row.site)]: row.views } })));

  const referrers = await get<TopList>(`/api/top?site=all&list=referrer&${range}`);
  assert.deepEqual(referrers.rows, [
    { value: 'https://news.test/item', total: 2, sites: { a: 1, b: 1 } },
    { value: 'https://b.test/', total: 1, sites: { a: 1 } },
  ]);
  const ofA = await get<TopList>(`/api/top?site=a&list=referrer&${range}`);
  assert.deepEqual(ofA.rows.map(row => row.value), ['https://b.test/', 'https://news.test/item']);
});

test('top: device lists count page views only, with the total for shares', async () => {
  const { get, add, addView } = await start();
  addView({ ts: from, site: 'a', path: '/' });
  addView({ ts: from, site: 'a', path: '/' });
  addView({ ts: from, site: 'b', path: '/', browser: 'Firefox', os: 'Linux', sw: 390, sh: 844, vw: 390, vh: 700, lang: 'nl-BE', device: 'mobile' });
  addView({ ts: from, site: 'b', path: '/', browser: 'Firefox', sw: null }); // no screen size: left out of that list
  add(from, 'a', 'api'); // not a page view

  const top = async (list: string) => {
    const { views, rows } = await get<TopList>(`/api/top?site=all&list=${list}&from=${from}&to=${from + hour}`);
    assert.equal(views, 4);
    return rows.map(row => [row.value, row.total]);
  };
  assert.deepEqual(await top('browser'), [['Chrome', 2], ['Firefox', 2]]);
  assert.deepEqual(await top('os'), [['Windows', 3], ['Linux', 1]]);
  assert.deepEqual(await top('device'), [['desktop', 3], ['mobile', 1]]);
  assert.deepEqual(await top('screen'), [['1920×1080', 2], ['390×844', 1]]);
  assert.deepEqual(await top('viewport'), [['1200×800', 3], ['390×700', 1]]);
  assert.deepEqual(await top('lang'), [['en', 3], ['nl-BE', 1]]);

  const empty = await get<TopList>(`/api/top?site=a&list=browser&from=${from + hour}&to=${from + 2 * hour}`);
  assert.deepEqual(empty, { list: 'browser', views: 0, rows: [] });
});

test('filters narrow page views, combine, and are bound rather than built into the SQL', async () => {
  const { get, addView, addCall, getSeries } = await start();
  const news = 'https://news.test/?a=1&b=2';
  addView({ ts: from, site: 'a', path: '/', referrer: news });
  addView({ ts: from, site: 'a', path: '/x', referrer: news, browser: 'Firefox' });
  addView({ ts: from, site: 'b', path: '/', browser: 'Firefox', sw: 390, sh: 844 });
  addCall('a', 'GET', '/', 200, 1);

  const range = `from=${from}&to=${from + hour}`;
  const paths = async (filter: string) => {
    const { rows } = await get<TopList>(`/api/top?site=all&list=path&${range}&${filter}`);
    return rows.map(row => `${Object.keys(row.sites)} ${row.value}`);
  };
  assert.deepEqual(await paths('browser=Firefox'), ['a /x', 'b /']);
  assert.deepEqual(await paths(`browser=Firefox&referrer=${encodeURIComponent(news)}`), ['a /x']);
  assert.deepEqual(await paths(`screen=${encodeURIComponent('390×844')}`), ['b /']);
  assert.deepEqual(await paths(`path=${encodeURIComponent("' OR 1=1 --")}`), []);

  assert.deepEqual((await getSeries('site=all&type=page&group=site&browser=Firefox', hour, from + hour)).counts, { a: [1], b: [1] });
  assert.deepEqual((await getSeries('site=all&type=api&group=site&browser=Firefox', hour, from + hour)).counts, { a: [1] }, 'API calls have no browser');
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
      { bot: 'Googlebot', hits: 12, sites: { a: 11, b: 1 }, paths: [{ site: 'a', path: '/', hits: 7 }, { site: 'a', path: '/x', hits: 4 }, { site: 'b', path: '/', hits: 1 }] },
      { bot: 'GPTBot', hits: 3, sites: { b: 3 }, paths: [{ site: 'b', path: '/blog', hits: 3 }] },
    ],
  });

  // A range inside one day still reads that whole day.
  const b = await get<Bots>(`/api/bots?site=b&from=${from + 25 * hour}&to=${from + 26 * hour}`);
  assert.deepEqual(b.bots, [{ bot: 'Googlebot', hits: 1, sites: { b: 1 }, paths: [{ site: 'b', path: '/', hits: 1 }] }]);
  assert.deepEqual((await get<Bots>(`/api/bots?site=a&from=${from + 72 * hour}&to=${from + 96 * hour}`)).bots, []);
});
