// jacket: records API calls and sends them to $JACKET_URL. `app.use(jacket)` before the API routes.
import type { IncomingMessage, ServerResponse } from 'node:http';

type ApiEvent = { ts: number; method: string; route: string; status: number; durationMs: number; ua: string };
const { JACKET_URL, JACKET_TOKEN } = process.env;
const buffer: ApiEvent[] = []; // capped at 500, so a down tracker never grows memory
const skip = new Set(['/healthz', '/api/health']);

if (JACKET_URL) {
  setInterval(() => {
    // 25 per POST stays under jacket's 16 KB body limit. A failed batch is dropped.
    while (buffer.length) {
      fetch(`${JACKET_URL}/e`, {
        method: 'POST', body: JSON.stringify(buffer.splice(0, 25)), signal: AbortSignal.timeout(2000),
        headers: { authorization: `Bearer ${JACKET_TOKEN}`, 'content-type': 'application/json' },
      }).catch(() => {});
    }
  }, 5000).unref();
}

type Req = IncomingMessage & { baseUrl?: string; originalUrl?: string; route?: { path: string } };

export function jacket(req: Req, res: ServerResponse, next: () => void) {
  if (!JACKET_URL) return next();
  const start = performance.now();
  res.on('finish', () => {
    const path = (req.originalUrl ?? req.url ?? '/').split('?')[0]!;
    if (skip.has(path) || buffer.length >= 500) return;
    buffer.push({
      ts: Date.now(), method: req.method ?? 'GET', status: res.statusCode, durationMs: performance.now() - start,
      route: req.route ? req.baseUrl + req.route.path : path, // the template (/api/items/:id) when a route matched
      ua: (req.headers['user-agent'] ?? '').slice(0, 256),
    });
  });
  next();
}
