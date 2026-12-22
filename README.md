# jacket

Self-made usage tracking for the self-hosted sites. [DESIGN.md](DESIGN.md) says what it records and why;
[PLAN.md](PLAN.md) lists the tickets.

One Node process, two ports:

- **public** `127.0.0.1:8101`: `GET /s.js` and `POST /e` only, behind Caddy.
- **private** `0.0.0.0:8100`: the dashboard and its read API, firewalled to the LAN. No login.

```bash
npm ci
mkdir -p data && echo '[{"name":"local","origins":["http://localhost:5173"]}]' > data/sites.json
npm start        # node src/main.ts
npm run check    # tsc + node --test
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
cd /opt/jacket && sudo -u jacket npm ci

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

**Updates**: `cd /opt/jacket && sudo -u jacket git pull && sudo -u jacket npm ci && sudo systemctl restart jacket`.
Edit `sites.json` the same way, then restart: it is read on start. `journalctl -u jacket -f` shows the log.

**Backups**: add `/opt/jacket/data` to whatever backs up `/opt/collections/data`. For a consistent copy while it
runs: `sqlite3 data/jacket.sqlite ".backup jacket-$(date +%F).sqlite"`.

**Checks after the first deploy**

- `sudo systemctl restart jacket`, then a reboot: both `/healthz` answer each time.
- From outside: `https://jacket.domain.com/s.js` loads, `https://jacket.domain.com/anything-else` is 404.
- From a phone on mobile data: `http://<public ip>:8100/` does not answer.
- Rate limit sees the visitor, not Caddy: from one machine, the 61st view in a minute gets 429, and another
  machine on another network still gets 204 straight after.

  ```bash
  for i in $(seq 61); do curl -s -o /dev/null -w '%{http_code} ' -H 'Origin: https://collections.domain.com' \
    --data '{"path":"/check"}' https://jacket.domain.com/e; done
  ```

  These test views land in the `events` table under `path = '/check'`; delete them afterwards.
