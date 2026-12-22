import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mock, test } from 'node:test';
import { listen, loadSnippet, startJacket } from './harness.ts';

type Snippet = typeof import('./express.ts');
mock.timers.enable({ apis: ['setInterval'] });

// A stand-in for an Express app: /api/items/:id sets req.route the way Express's router does.
async function app({ jacket }: Snippet) {
  return listen((req: IncomingMessage & { baseUrl?: string; route?: { path: string } }, res: ServerResponse) =>
    jacket(req, res, () => {
      if (/^\/api\/items\/\d+$/.test(req.url!)) Object.assign(req, { baseUrl: '/api', route: { path: '/items/:id' } });
      res.writeHead(req.url === '/missing' ? 404 : 200).end('ok');
    }));
}

test('README carries the snippet verbatim', () => {
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes(readFileSync(new URL('./express.ts', import.meta.url), 'utf8')));
});

test('events arrive with the route template, health checks skipped', async () => {
  const jacket = await startJacket();
  const base = await app(await loadSnippet<Snippet>('express.ts', jacket.url));
  for (const path of ['/api/items/42', '/missing', '/raw?token=secret', '/healthz', '/api/health']) await fetch(base + path);
  mock.timers.tick(5000);
  assert.deepEqual(await jacket.waitForRows(3), [
    { method: 'GET', path: '/api/items/:id', status: 200 },
    { method: 'GET', path: '/missing', status: 404 },
    { method: 'GET', path: '/raw', status: 200 },
  ]);
});

test('the buffer stops at 500 entries', async () => {
  const jacket = await startJacket();
  const base = await app(await loadSnippet<Snippet>('express.ts', jacket.url));
  for (let i = 0; i < 600; i++) await fetch(`${base}/x`);
  mock.timers.tick(5000);
  assert.equal((await jacket.waitForRows(600)).length, 500);
});

test('tracker down: the app still answers', async () => {
  const base = await app(await loadSnippet<Snippet>('express.ts', 'http://127.0.0.1:1'));
  for (let i = 0; i < 30; i++) await fetch(`${base}/x`);
  mock.timers.tick(5000);
  assert.equal((await fetch(`${base}/x`)).status, 200);
});

test('JACKET_URL unset: no timer, no listener', async () => {
  const setInterval = mock.method(globalThis, 'setInterval');
  const { jacket } = await loadSnippet<Snippet>('express.ts', undefined);
  assert.equal(setInterval.mock.callCount(), 0);
  const res = { on: mock.fn() } as unknown as ServerResponse;
  const next = mock.fn();
  jacket({ url: '/x', headers: {} } as IncomingMessage, res, next);
  assert.equal(next.mock.callCount(), 1);
  assert.equal((res.on as unknown as ReturnType<typeof mock.fn>).mock.callCount(), 0);
});
