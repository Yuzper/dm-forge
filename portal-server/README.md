# DM Forge player portal server

The server behind the player portal (docs/player-portal-plan.md). It does not
decide what anyone may see: DM Forge projects one bundle per player and pushes
them here, and this server hands each signed-in player their own bundle and the
images listed in it.

Two processes from one image, both listening on localhost only:

| Process | Port | Exposed with | Who uses it |
|---|---|---|---|
| `player` (app/player_app.py) | 127.0.0.1:8000 | `tailscale funnel` (public HTTPS) | players' browsers and installed apps |
| `dm` (app/dm_app.py) | 127.0.0.1:8001 | `tailscale serve` (tailnet only) + DM token | DM Forge |

Only the `dm` container gets `.env`, so the internet-facing process never holds
the DM token. There is no DM route in the player app at all.

## Local development

```
cd portal-server
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # Linux/macOS: .venv/bin/pip
.venv/Scripts/python dev.py
```

The player app is at http://localhost:8000 and the DM API at http://localhost:8001.
DM token: `dev-token-not-for-production-use`. Data goes to `portal-server/.dev-data/`
(gitignored). In the Claude desktop app, the `portal-server` launch configuration
runs the same thing.

In DM Forge: Players → Portal → address `http://localhost:8001`, that token, Save,
Push to portal. Build the web app first (`npm run build:viewer`), because pushes
upload it.

## Deploy on the mini PC

1. Copy this folder to the server:
   `scp -r portal-server/ user@ubuntu-server:/opt/stacks/dm-portal`
2. On the server:
   ```
   cd /opt/stacks/dm-portal
   cp .env.example .env && chmod 600 .env
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"   # paste into PORTAL_DM_TOKEN
   nano .env                                                        # also set PORTAL_PUBLIC_URL
   mkdir -p data && sudo chown 10001:10001 data                     # the container's user
   docker compose up -d --build
   curl -s localhost:8000/site.json                                 # {"format":3,"mode":"portal",...}
   ```
3. Tailscale (on the host, not in a container):
   ```
   sudo tailscale funnel --bg --https=443 http://127.0.0.1:8000    # public: players
   sudo tailscale serve  --bg --https=9443 http://127.0.0.1:8001   # tailnet only: DM Forge
   tailscale funnel status
   ```
   Port 9443 is on purpose: Funnel only works on 443, 8443 and 10000, so the DM API
   can't be made public by mistake. Funnel needs HTTPS certificates turned on for
   the tailnet and the `funnel` node attribute for this machine in the policy file.
4. Policy file (sketch, adapt to yours): tag the node `tag:public`, give it the
   `funnel` attribute, let admins reach it, and give `tag:public` no rules of its
   own so it can't reach anything else. With the current allow-all ACL that last
   part only holds once allow-all is replaced by explicit rules.

## Connect DM Forge

Players → Portal: the address is `https://<node>.<tailnet>.ts.net:9443` (the
`serve` one, never the Funnel one), the token is `PORTAL_DM_TOKEN`. Save, then Push
to portal. The first push claims the portal for that campaign; a different
campaign is refused.

Players open `PORTAL_PUBLIC_URL` and sign in with the username and password from
DM Forge. They can change their password on the Account page; after that, DM
Forge shows "Changed by player", and "Reset password" sets it back to the one in
DM Forge.

## Backups

Only the database needs a backup. Bundles, images and the web app come back with
the next push; accounts and the players' notes (and, later, builds) exist nowhere else.

```
docker compose exec -T dm python -m app.backup            # -> data/backups/, keeps 14
```

A daily cron line: `0 4 * * * cd /opt/stacks/dm-portal && docker compose exec -T dm python -m app.backup >/dev/null`.
That keeps snapshots on the same disk; copying `data/backups/` somewhere else is
still to be decided (the homelab's backup destination is open).

## Updating

Server code: copy the folder again and `docker compose up -d --build`. The web
app players see is not part of the image: DM Forge uploads the build it ships
with on every push, so the app and the data format always match.

## Starting over

`docker compose down`, delete `data/portal.db*` (and `data/images`, `data/site`),
`docker compose up -d`. Every player gets their account back from DM Forge's
password on the next push.
