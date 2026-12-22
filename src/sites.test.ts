import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadSites } from './sites.ts';

function sitesFile(content: unknown): string {
  const file = join(mkdtempSync(join(tmpdir(), 'jacket-')), 'sites.json');
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
}

const token = 'a'.repeat(32);

test('missing or invalid sites.json stops with a clear error', () => {
  assert.throws(() => loadSites(join(tmpdir(), 'no-such-dir', 'sites.json')), /Cannot read sites file/);
  assert.throws(() => loadSites(sitesFile('{ nope')), /Cannot read sites file/);
  assert.throws(() => loadSites(sitesFile([])), /non-empty array/);
  assert.throws(() => loadSites(sitesFile([{ name: 'a', origins: ['https://a.com/'] }])), /origins/);
  assert.throws(() => loadSites(sitesFile([{ name: 'a', origins: [], token: 'short' }])), /token/);
  assert.throws(() => loadSites(sitesFile([{ name: 'all', origins: [] }])), /reserved/);
});

test('origin lookup is exact; token lookup finds the site', () => {
  const sites = loadSites(sitesFile([
    { name: 'a', origins: ['https://a.com'], token },
    { name: 'b', origins: ['https://b.com'] },
  ]));
  assert.equal(sites.byOrigin('https://a.com'), 'a');
  assert.equal(sites.byOrigin('https://a.com.evil.com'), undefined);
  assert.equal(sites.byOrigin('http://a.com'), undefined);
  assert.equal(sites.byToken(token), 'a');
  assert.equal(sites.byToken('b'.repeat(32)), undefined);
  assert.equal(sites.byToken(''), undefined);
  assert.deepEqual(sites.names, ['a', 'b']);
});
