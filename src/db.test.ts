import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { day, openDb, prune } from './db.ts';

test('a fresh file gets the schema; a second open changes nothing', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'jacket-')), 'jacket.sqlite');
  const schema = (db: ReturnType<typeof openDb>) => db.prepare('SELECT sql FROM sqlite_master ORDER BY name').all();
  const first = openDb(file);
  first.prepare("INSERT INTO events (ts, site, type) VALUES (1, 'a', 'page')").run();
  const before = schema(first);
  first.close();
  const second = openDb(file);
  assert.deepEqual(schema(second), before);
  assert.equal(second.prepare('SELECT count(*) AS n FROM events').get()?.n, 1);
});

test('retention deletes a 13-month-old row and keeps an 11-month-old one', () => {
  const db = openDb(':memory:');
  const now = Date.UTC(2026, 11, 22);
  const monthsAgo = (m: number) => Date.UTC(2026, 11 - m, 22);
  for (const ts of [monthsAgo(13), monthsAgo(11)]) {
    db.prepare("INSERT INTO events (ts, site, type) VALUES (?, 'a', 'page')").run(ts);
    db.prepare("INSERT INTO bot_hits VALUES (?, 'a', 'Googlebot', '/', 1)").run(day(ts));
  }
  prune(db, now);
  assert.deepEqual(db.prepare('SELECT ts FROM events').all().map(r => r.ts), [monthsAgo(11)]);
  assert.deepEqual(db.prepare('SELECT day FROM bot_hits').all().map(r => r.day), [day(monthsAgo(11))]);
});
