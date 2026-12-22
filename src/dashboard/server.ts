import type { IncomingMessage, ServerResponse } from 'node:http';

// Read API and static dashboard arrive in DASH-1.
export function createDashboard() {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(req.method === 'GET' && req.url === '/healthz' ? 200 : 404).end();
  };
}
