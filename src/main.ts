import { mkdirSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { join } from 'node:path';
import { createDashboard } from './dashboard/server.ts';
import { openDb, prune } from './db.ts';
import { createIngest } from './ingest/server.ts';
import { loadSites } from './sites.ts';

const { DATA_DIR = './data', PUBLIC_HOST = '127.0.0.1', PUBLIC_PORT = '8101', PRIVATE_PORT = '8100' } = process.env;

mkdirSync(DATA_DIR, { recursive: true });
const sites = loadSites(join(DATA_DIR, 'sites.json'));
const db = openDb(join(DATA_DIR, 'jacket.sqlite'));

prune(db);
setInterval(() => prune(db), 24 * 60 * 60 * 1000);

const listen = (handler: RequestListener, port: string, host: string, label: string) =>
  createServer(handler).listen(Number(port), host, () => console.log(`${label} listening on ${host}:${port}`));

listen(createIngest({ db, sites }), PUBLIC_PORT, PUBLIC_HOST, 'public (ingest)');
listen(createDashboard({ db, sites }), PRIVATE_PORT, '0.0.0.0', 'private (dashboard)');
