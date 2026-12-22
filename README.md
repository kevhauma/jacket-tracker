# jacket

Self-made usage tracking for the self-hosted sites. [DESIGN.md](DESIGN.md) says what it records and why;
[PLAN.md](PLAN.md) lists the tickets.

One Node process, two ports:

- **public** `127.0.0.1:8101`: `GET /s.js` and `POST /e` only, behind Caddy.
- **private** `0.0.0.0:8100`: the dashboard and its read API, firewalled to the LAN. No login.

```bash
npm ci
npm run build    # the dashboard, into dashboard/dist (served on the private port)
mkdir -p data && echo '[{"name":"local","origins":["http://localhost:5173"]}]' > data/sites.json
npm start        # node src/main.ts
npm run check    # tsc + node --test
```

## Page views

`<script defer src="https://jacket.domain.com/s.js"></script>` in the site's `<head>`, production only. When a
path segment is a secret or an id (`/display/<token>`), list the prefixes in front of it:
`data-mask="/display/,/remote/"` sends `/display/:id`.

## Backend middleware

A backend reports its API calls with one pasted file and two env vars, no shared package. Add the site to
`sites.json` with a `token` (`openssl rand -hex 32`), then in the app's environment:

```bash
JACKET_URL=https://jacket.domain.com   # unset (dev): the middleware does nothing and starts no timer
JACKET_TOKEN=<the site's token from sites.json>
```

Each copy records `{ ts, method, route, status, durationMs, ua }` per response, skips `/healthz` and
`/api/health`, buffers up to 500 entries in memory, and flushes every 5 s with a 2 s timeout. A failed flush drops
the batch, so a down tracker never slows the app. jacket strips query strings and turns numeric / UUID / long-hex
path segments into `:id`.

**Express** ([examples/express.ts](examples/express.ts)): `app.use(jacket)` before the API routes. When a route
matched, it sends the template (`/api/items/:id`); otherwise the raw path.

```ts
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
```

**TanStack Start, or any fetch handler** ([examples/fetch.ts](examples/fetch.ts)): wrap the server entry's `fetch`.

```ts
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
```

## Deploy

Same pattern as collections: a git checkout in `/opt/jacket`, a systemd unit running `npm start`, settings in
`/etc/jacket.env`, data in `/opt/jacket/data/` (`jacket.sqlite`, `sites.json`).

**Node ≥ 23.6 with `node:sqlite`** on the `PATH` (`/usr/bin` or `/usr/local/bin`, not nvm). Check first, upgrade
if either command fails:

```bash
node -v && node -e "require('node:sqlite')" && echo ok
```

One-time setup:

```bash
sudo useradd --system --home-dir /opt/jacket --shell /usr/sbin/nologin jacket
sudo git clone <jacket repo> /opt/jacket && sudo chown -R jacket:jacket /opt/jacket
cd /opt/jacket && sudo -u jacket npm ci && sudo -u jacket npm run build

# One entry per site; the token is for backends (README § Backend middleware).
sudo -u jacket mkdir -p data
sudo -u jacket tee data/sites.json >/dev/null <<EOF
[{ "name": "collections", "origins": ["https://collections.domain.com"], "token": "$(openssl rand -hex 32)" }]
EOF
sudo chmod 600 data/sites.json

sudo cp deploy/jacket.service /etc/systemd/system/jacket.service
sudo systemctl daemon-reload && sudo systemctl enable --now jacket
curl -fsS http://127.0.0.1:8101/healthz && curl -fsS http://127.0.0.1:8100/healthz && echo ok
```

**Caddy**: add a DNS record for `jacket.domain.com` pointing at the server, then:

```
jacket.domain.com {
	reverse_proxy 127.0.0.1:8101
}
```

Caddy sets `X-Forwarded-For` to the visitor's IP by default, which is what the page-view rate limit keys on.

**Firewall**: 8101 listens on `127.0.0.1` only, so only Caddy reaches it. Open 8100 to the LAN alone (adjust the
subnet):

```bash
sudo ufw allow from 192.168.1.0/24 to any port 8100 proto tcp
```

**LAN-only sites** (an app at `http://192.168.1.x:port`, no public domain): their browsers would need NAT loopback
to reach `jacket.domain.com`. Instead, set `PUBLIC_HOST=0.0.0.0` in `/etc/jacket.env`, open 8101 to the LAN only,
and give those apps `JACKET_URL=http://<jacket's LAN IP>:8101`. Caddy still reaches `127.0.0.1:8101`, and the router
forwards nothing to 8101. Direct requests carry no `X-Forwarded-For`, so the rate limit keys on the socket address.

```bash
sudo ufw allow from 192.168.1.0/24 to any port 8101 proto tcp
```

**Updates**: `cd /opt/jacket && sudo -u jacket git pull && sudo -u jacket npm ci && sudo -u jacket npm run build &&
sudo systemctl restart jacket`.
Edit `sites.json` the same way, then restart: it is read on start. `journalctl -u jacket -f` shows the log.

**Backups**: add `/opt/jacket/data` to whatever backs up `/opt/collections/data`. For a consistent copy while it
runs: `sqlite3 data/jacket.sqlite ".backup jacket-$(date +%F).sqlite"`.

**Checks after the first deploy**

- `sudo systemctl restart jacket`, then a reboot: both `/healthz` answer each time.
- From outside: `https://jacket.domain.com/s.js` loads, `https://jacket.domain.com/anything-else` is 404.
- From the LAN: `http://<lan ip>:8100/` shows the dashboard. From a phone on mobile data it does not answer.
- Rate limit sees the visitor, not Caddy: from one machine, the 61st view in a minute gets 429, and another
  machine on another network still gets 204 straight after.

  ```bash
  for i in $(seq 61); do curl -s -o /dev/null -w '%{http_code} ' -H 'Origin: https://collections.domain.com' \
    --data '{"path":"/check"}' https://jacket.domain.com/e; done
  ```

  These test views land in the `events` table under `path = '/check'`; delete them afterwards.
