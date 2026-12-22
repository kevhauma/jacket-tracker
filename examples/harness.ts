// A running jacket on a random port, for the snippet tests.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { openDb } from '../src/db.ts';
import { createIngest } from '../src/ingest/server.ts';
import { loadSites } from '../src/sites.ts';

export const token = 'k'.repeat(32);

export async function listen(handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function startJacket() {
  const sitesPath = join(mkdtempSync(join(tmpdir(), 'jacket-')), 'sites.json');
  writeFileSync(sitesPath, JSON.stringify([{ name: 'app', origins: ['https://app.example.com'], token }]));
  const db = openDb(':memory:');
  const url = await listen(createIngest({ db, sites: loadSites(sitesPath) }));
  const rows = () => db.prepare('SELECT method, path, status FROM events ORDER BY path').all().map(row => ({ ...row }));
  /** The rows once there are `count` of them, or whatever is there after 2 s. */
  async function waitForRows(count: number) {
    for (let i = 0; i < 40 && rows().length < count; i++) await sleep(50);
    return rows();
  }
  return { url, rows, waitForRows };
}

/** Imports a snippet as a fresh module with the given JACKET_URL (unset when undefined). */
export async function loadSnippet<T>(file: string, jacketUrl: string | undefined): Promise<T> {
  if (jacketUrl === undefined) delete process.env.JACKET_URL;
  else process.env.JACKET_URL = jacketUrl;
  process.env.JACKET_TOKEN = token;
  return import(`./${file}?${Math.random()}`);
}
