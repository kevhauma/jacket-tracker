# INF-2 · Deploy: systemd, Caddy, firewall

**Priority:** P1 · **Area:** Infra · **Type:** Infra

## User story

As the owner, I want jacket running on the server like collections and swap, so it survives reboots
and the public port is the only thing the internet sees.

## Description

DESIGN.md § Deploy. Copy the pattern of
[collections.service](../../collections/deploy/collections.service).

## Current situation (as-is)

Nothing deployed. The server's Node version is unknown.

## Desired result (to-be)

- `deploy/jacket.service`: `User=jacket`, `WorkingDirectory=/opt/jacket`,
  `EnvironmentFile=-/etc/jacket.env`, `ExecStart=/usr/bin/env npm start`, `Restart=on-failure`,
  `NoNewPrivileges=yes`, `PrivateTmp=yes`.
- Data in `/opt/jacket/data/` (`jacket.sqlite`, `sites.json` mode 600, owned by `jacket`).
- Caddy: `jacket.domain.com { reverse_proxy 127.0.0.1:8101 }` and a DNS record for it.
- Firewall: 8100 open to the LAN only; 8101 bound to `127.0.0.1`.
- `README.md` § Deploy with the install steps.

## Acceptance criteria

- [ ] Server Node is ≥ 23.6 with `node:sqlite` (else upgrade first).
- [ ] `systemctl restart jacket` → both ports up; reboot → both up again.
- [ ] `https://jacket.domain.com/s.js` loads from outside; `https://jacket.domain.com/anything-else` is 404.
- [ ] Port 8100 is unreachable from outside the LAN (test from a phone on mobile data).
- [ ] Caddy passes `X-Forwarded-For` (default) and the rate limit sees the visitor IP, not `127.0.0.1`.

## Notes

- Backups: the SQLite file goes into whatever backs up `/opt/collections/data` today.
