import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('./s.js', import.meta.url), 'utf8');

test('s.js is under 1 KB', () => {
  assert.ok(Buffer.byteLength(source) < 1024, `${Buffer.byteLength(source)} bytes`);
});

test('s.js sends one view on load and one per new SPA path', () => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const listeners: Record<string, () => void> = {};
  const location = { pathname: '/start' };
  const history = { pushState: (_s: unknown, _t: string, path: string) => { location.pathname = path; } };
  runInNewContext(source, {
    URL,
    document: { currentScript: { src: 'https://jacket.example.com/s.js' }, referrer: 'https://search.example/q?x=secret#h' },
    location,
    history,
    screen: { width: 1920, height: 1080 },
    innerWidth: 1200,
    innerHeight: 800,
    navigator: { language: 'nl-BE', sendBeacon: (url: string, body: string) => sent.push({ url, body: JSON.parse(body) }) },
    addEventListener: (type: string, fn: () => void) => { listeners[type] = fn; },
  });
  history.pushState(null, '', '/a');
  history.pushState(null, '', '/a'); // same path twice: deduped
  location.pathname = '/start';
  listeners.popstate!();

  assert.deepEqual(sent.map(s => s.body.path), ['/start', '/a', '/start']);
  assert.equal(sent[0]!.url, 'https://jacket.example.com/e');
  assert.deepEqual(sent[0]!.body, {
    path: '/start', referrer: 'https://search.example/q', sw: 1920, sh: 1080, vw: 1200, vh: 800, lang: 'nl-BE',
  });
  assert.equal(sent[1]!.body.referrer, '');
});
