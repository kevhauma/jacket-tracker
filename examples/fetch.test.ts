import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock, test } from 'node:test';
import { loadSnippet, startJacket } from './harness.ts';

type Snippet = typeof import('./fetch.ts');
mock.timers.enable({ apis: ['setInterval'] });

const handler = async (request: Request) => new Response('ok', { status: new URL(request.url).pathname === '/missing' ? 404 : 200 });
const get = (path: string) => new Request(`http://app.example.com${path}`, { headers: { 'user-agent': 'test' } });

test('README carries the snippet verbatim', () => {
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes(readFileSync(new URL('./fetch.ts', import.meta.url), 'utf8')));
});

test('events arrive with the raw path (jacket turns ids into :id), health checks skipped', async () => {
  const jacket = await startJacket();
  const app = (await loadSnippet<Snippet>('fetch.ts', jacket.url)).withJacket(handler);
  for (const path of ['/api/items/42', '/missing', '/raw?token=secret', '/healthz', '/api/health']) await app(get(path));
  mock.timers.tick(5000);
  assert.deepEqual(await jacket.waitForRows(3), [
    { method: 'GET', path: '/api/items/:id', status: 200 },
    { method: 'GET', path: '/missing', status: 404 },
    { method: 'GET', path: '/raw', status: 200 },
  ]);
});

test('the buffer stops at 500 entries', async () => {
  const jacket = await startJacket();
  const app = (await loadSnippet<Snippet>('fetch.ts', jacket.url)).withJacket(handler);
  for (let i = 0; i < 600; i++) await app(get('/x'));
  mock.timers.tick(5000);
  assert.equal((await jacket.waitForRows(600)).length, 500);
});

test('tracker down: the app still answers', async () => {
  const app = (await loadSnippet<Snippet>('fetch.ts', 'http://127.0.0.1:1')).withJacket(handler);
  for (let i = 0; i < 30; i++) await app(get('/x'));
  mock.timers.tick(5000);
  assert.equal((await app(get('/x'))).status, 200);
});

test('JACKET_URL unset: no timer, and the handler comes back unwrapped', async () => {
  const setInterval = mock.method(globalThis, 'setInterval');
  const { withJacket } = await loadSnippet<Snippet>('fetch.ts', undefined);
  assert.equal(setInterval.mock.callCount(), 0);
  assert.equal(withJacket(handler), handler);
});
