// jacket: records API calls and sends them to $JACKET_URL. Wrap the server entry's fetch handler
// (TanStack Start: `src/server/entry.ts`): `fetch: withJacket(async (request, ...rest) => …)`.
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

export function withJacket<A extends [Request, ...unknown[]]>(handler: (...args: A) => Response | Promise<Response>) {
  if (!JACKET_URL) return handler;
  return async (...args: A) => {
    const start = performance.now();
    const response = await handler(...args); // duration is time to headers, not to the end of a streamed body
    const path = new URL(args[0].url).pathname;
    if (!skip.has(path) && buffer.length < 500) {
      buffer.push({
        ts: Date.now(), method: args[0].method, route: path, status: response.status,
        durationMs: performance.now() - start, ua: (args[0].headers.get('user-agent') ?? '').slice(0, 256),
      });
    }
    return response;
  };
}
