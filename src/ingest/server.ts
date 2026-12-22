import type { IncomingMessage, ServerResponse } from 'node:http';

// Event routes arrive in ING-3 and ING-4.
export function createIngest() {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(req.method === 'GET' && req.url === '/healthz' ? 200 : 404).end();
  };
}
