import { createServer, type RequestListener } from 'node:http';
import { createDashboard } from './dashboard/server.ts';
import { createIngest } from './ingest/server.ts';

const { PUBLIC_HOST = '127.0.0.1', PUBLIC_PORT = '8101', PRIVATE_PORT = '8100' } = process.env;

const listen = (handler: RequestListener, port: string, host: string, label: string) =>
  createServer(handler).listen(Number(port), host, () => console.log(`${label} listening on ${host}:${port}`));

listen(createIngest(), PUBLIC_PORT, PUBLIC_HOST, 'public (ingest)');
listen(createDashboard(), PRIVATE_PORT, '0.0.0.0', 'private (dashboard)');
