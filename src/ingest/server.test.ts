import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../db.ts';
import { loadSites } from '../sites.ts';
import { createIngest } from './server.ts';

const origin = 'https://a.example.com';
const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const now = Date.UTC(2026, 11, 22, 12);

const sitesPath = join(mkdtempSync(join(tmpdir(), 'jacket-')), 'sites.json');
writeFileSync(sitesPath, JSON.stringify([{ name: 'a', origins: [origin] }]));
const sites = loadSites(sitesPath);

async function start() {
  const db = openDb(':memory:');
  const server = createServer(createIngest({ db, sites, now: () => now }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const rows = (sql: string) => db.prepare(sql).all().map(row => ({ ...row }));
  const view = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/e`, {
      method: 'POST',
      headers: { origin, 'user-agent': chrome, 'content-type': 'text/plain', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { base, rows, view };
}

test('serves s.js with a short cache, /healthz, and 404 for anything else', async () => {
  const { base } = await start();
  const script = await fetch(`${base}/s.js`);
  assert.equal(script.status, 200);
  assert.equal(script.headers.get('cache-control'), 'public, max-age=3600');
  assert.match(await script.text(), /sendBeacon/);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(`${base}/api/sites`)).status, 404);
  assert.equal((await fetch(`${base}/e`)).status, 404);
});

test('a page view from a known origin lands as one row, query and hash stripped', async () => {
  const { view, rows } = await start();
  const res = await view({ path: '/a?token=x#y', referrer: 'https://ref.example/p?q=1#z', sw: 1920, sh: 1080, vw: 1200, vh: 800, lang: 'en' });
  assert.equal(res.status, 204);
  assert.deepEqual(rows('SELECT ts, site, type, path, referrer, screen_w, viewport_h, lang, browser, browser_version, os, device FROM events'), [{
    ts: now, site: 'a', type: 'page', path: '/a', referrer: 'https://ref.example/p', screen_w: 1920, viewport_h: 800,
    lang: 'en', browser: 'Chrome', browser_version: 131, os: 'Windows', device: 'desktop',
  }]);
});

test('unknown, localhost and missing origins are dropped', async () => {
  const { view, rows } = await start();
  for (const o of ['https://evil.example.com', 'http://localhost:5173', '']) {
    assert.equal((await view({ path: '/' }, { origin: o })).status, 204);
  }
  assert.equal(rows('SELECT * FROM events').length, 0);
});

test('a 17 KB body gets 413 and nothing is stored', async () => {
  const { view, rows } = await start();
  assert.equal((await view({ path: '/', lang: 'x'.repeat(17 * 1024) })).status, 413);
  assert.equal(rows('SELECT * FROM events').length, 0);
});

test('a malformed page view gets 400', async () => {
  const { view } = await start();
  assert.equal((await view('not json')).status, 400);
  assert.equal((await view({ path: 'no-slash' })).status, 400);
});

test('the 61st view in a minute from one IP is dropped; another IP is not affected', async () => {
  const { view, rows } = await start();
  const statuses = [];
  for (let i = 0; i < 61; i++) statuses.push((await view({ path: '/' }, { 'x-forwarded-for': '1.1.1.1, 10.0.0.1' })).status);
  assert.deepEqual(statuses.slice(-2), [204, 429]);
  assert.equal((await view({ path: '/' }, { 'x-forwarded-for': '2.2.2.2' })).status, 204);
  assert.equal(rows('SELECT * FROM events').length, 61);
});

test('bot page views go to bot_hits, not events', async () => {
  const { view, rows } = await start();
  await view({ path: '/a' }, { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' });
  await view({ path: '/a' }, { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' });
  assert.equal(rows('SELECT * FROM events').length, 0);
  assert.deepEqual(rows('SELECT day, site, bot, path, hits FROM bot_hits ORDER BY bot'), [
    { day: '2026-12-22', site: 'a', bot: 'Googlebot', path: '/a', hits: 2 },
  ]);
});
