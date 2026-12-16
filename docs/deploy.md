# Running it for your playgroup (Docker)

Development uses Nix and direnv (see the [README](../README.md)). To run the app on a home server
for other people, use Docker Compose: one image runs both the web app and the worker, next to
Postgres.

## First start

```sh
cp .env.example .env
# Edit .env: set AUTH_SECRET (e.g. `openssl rand -hex 32`), APP_URL, POSTGRES_PASSWORD.
docker compose up -d --build
```

What starts (see `docker-compose.yml`):

| Service   | Does                                                                                         |
| --------- | -------------------------------------------------------------------------------------------- |
| `db`      | Postgres 17, data in the `pgdata` volume                                                     |
| `migrate` | brings the database schema up to date, then exits (the app and worker wait for it)           |
| `app`     | the web app on `http://localhost:${PORT}` (3000 by default)                                  |
| `worker`  | the nightly catalog sync, syncs admins queue from **Admin → Catalog**, and draft pick timers |

Open the app and **register**: the first account becomes the admin. The worker's **first sync
starts within a minute** of the first start, because a new install has never synced. It
downloads Scryfall's card data (about 80 MB) and MTGJSON's files for the current Standard sets
(and their Commander companion sets), which takes a minute or two. Watch it with
`docker compose logs -f worker`, or on **Admin → Catalog**.

## Every day

- **Nightly sync** at `SYNC_TIME` (default 04:00, in `TZ`): new prices, and new sets you enabled.
- **Sealed contents files:** products MTGJSON lists with no contents are filled in from `data/sealed-contents/` (built into the image; set `SEALED_CONTENTS_DIR` to a mounted folder to add your own, see its README).
- **Card features** (what each card does, ADR 0027) are filled in by the nightly sync. After an
  update that raises the features version, the next sync recomputes them, or run
  `pnpm worker sync features` now.
- **Card images** are fetched from Scryfall the first time someone views a card, then served from
  the `images` volume. The worker also fetches the small images of enabled sets in the background,
  50 at a time.
- **Updating the app:** `git pull && docker compose up -d --build`. Migrations run automatically
  before the new version starts.

## Backups

```sh
scripts/ops/backup.sh                     # writes backups/tcg-<date>.sql.gz
gunzip -c backups/tcg-….sql.gz | docker compose exec -T db psql -U tcg -d tcg   # restore
```

Back up the `images` and `sync-cache` volumes too if you like. They can always be downloaded
again, so they aren't essential.

## Checks

```sh
docker compose exec worker pnpm worker health          # database reachable?
docker compose exec worker pnpm worker check-packs     # every booster recipe opens correctly
docker compose exec worker pnpm worker check-products  # every product for sale contains something
```

## Behind a reverse proxy

The app serves plain HTTP. For access from outside your network, put it behind a reverse proxy
with TLS (Caddy, nginx, Traefik), and set `APP_URL` to the public `https://` address, since invite
links and cookies use it.

Live drafts keep a long-lived HTTP response open per player (Server-Sent Events, ADR 0018). The
app sends `X-Accel-Buffering: no`, which nginx (and Nginx Proxy Manager) honor, so nothing needs
configuring there. If a proxy buffers the stream anyway, the draft page notices and falls back to
reloading every 5 seconds, which works but feels less live.

## Connect an LLM

Players can let an AI assistant read their cards, decks and wishlist and help build decks
(design doc 28). Each player makes an **access token** on **Account → Access tokens**, which
also shows copy-ready setup for their client. Two endpoints, both signed in with
`Authorization: Bearer pl_…`:

| Endpoint                      | For                                                              |
| ----------------------------- | ---------------------------------------------------------------- |
| `POST /api/mcp`               | any MCP client (Streamable HTTP, stateless; JSON responses)      |
| `POST /api/tools/<tool>`      | plain function calling; the tool's input is the JSON body        |
| `GET /api/tools/openapi.json` | the OpenAPI 3.1 description of those tools, to import (no token) |

Clients that only start local (stdio) MCP servers connect through the `mcp-remote` bridge:
`npx -y mcp-remote https://proxylib.example.com/api/mcp --header "Authorization:Bearer pl_…"`.

From outside your network, serve the app over **HTTPS** (above): the token travels in a header.
No token can buy, sell, open packs, trade or delete anything; an admin password reset or
disabling a player revokes that player's tokens.

**Web connectors** (claude.ai's **Settings → Connectors → Add custom connector**, ChatGPT on the
web) sign in with OAuth instead (design doc 30): give them `https://proxylib.example.com/api/mcp`
and nothing else. They register themselves, send you to an approval page where you choose what
they may do, and get an ordinary access token, listed and revoked on **Account → Access
tokens**. The app must be reachable from the internet over HTTPS, and `APP_URL` must be its
public address (the OAuth endpoints are built from it).

## Deploying to a Portainer server

`scripts/ops/deploy.sh` deploys to a Docker server managed by Portainer, as the stack
**proxylib-stack**. Your server's details live in **`deploy/local.env`**, which git ignores:
copy [`deploy/local.env.example`](../deploy/local.env.example) and fill in the server
(`DEPLOY_HOST`), the public address (`DEPLOY_APP_URL`), the port and the time zone. Below,
`your-server` and `https://proxylib.example.com` stand for your values.

| Piece      | Where                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack file | [`deploy/stack.yml`](../deploy/stack.yml): `docker-compose.yml` without the build step (Portainer stacks can't build)                       |
| App port   | `DEPLOY_PORT` on the server (3470 in the example; pick one that's free)                                                                     |
| HTTPS      | a reverse proxy (e.g. Nginx Proxy Manager): your domain → `http://your-server:3470`, a Let's Encrypt certificate, HTTPS only, websockets on |
| Settings   | the stack's **environment variables** in Portainer (`APP_URL`, `AUTH_SECRET`, `POSTGRES_PASSWORD`, `PORT`, `SYNC_TIME`, `TZ`, `IMAGE_TAG`)  |
| Data       | Docker volumes `proxylib-stack_pgdata` (the database), `…_images`, `…_sync-cache`, `…_backups`                                              |

### Deploying

From this repo, after committing (and running the tests):

```sh
scripts/ops/deploy.sh
```

It builds the image here, tags it with the commit (`proxy-library:<commit>`), copies it to the
server over SSH (the image isn't in a registry), and creates or updates the stack through
Portainer's API. Migrations run before the new version starts. It needs a Portainer access token
(**Portainer → My account → Access tokens**) saved in `~/.config/proxy-library/portainer-token`
on this machine (`chmod 600`; never in the repo).

The **first** deploy creates the stack with new random `AUTH_SECRET` and `POSTGRES_PASSWORD`
values, sent straight to Portainer. Later deploys keep every setting and only change
`IMAGE_TAG`.

**Right after the first deploy, register your account**: on a new database, the first account
becomes the admin, and anyone who can reach the site could otherwise take that role.

**Roll back**: in Portainer, open the stack, set `IMAGE_TAG` to the previous commit
(`docker images proxy-library` on the server lists it), and update the stack. After a healthy
deploy, the script removes every other `proxy-library` image both here and on the server, keeping
only the new one and the one it replaced (plus `:latest` here). To go further back, check out
the older commit and deploy it.

**Change a setting** (for example `SYNC_TIME`): edit the environment variable in Portainer and
update the stack. Don't change `AUTH_SECRET` (it signs everyone out) or `POSTGRES_PASSWORD`
(the database keeps the password it was created with).

The containers opt out of **Watchtower** (if your server runs it), which would try to pull the
app's image from a registry.

### Official product photos (WPN)

The sync reads each enabled set's Wizards Play Network page (one a second) and downloads the
product photos and key art (about 35 MB for 20 sets, in the `images` volume). The first time
takes about 8 minutes; later syncs only read new or recent sets and fetch new images. Anything
without a photo shows generated art. Check and correct matches on **Admin → Photos**.

### Signing in: use the domain

When `APP_URL` is an `https://` address, sign-in cookies are marked HTTPS-only: sign in through
the domain, not `http://your-server:3470` (by design).

### Signing in with Authentik (optional)

Passwords always work. To add a "Sign in with Authentik" button, set these in `.env` (or in the
`proxylib-stack` environment in Portainer). All of them are optional, but the first three go
together: a half-set group stops the app at start-up with a message.

| Variable             | Meaning                                                                         |
| -------------------- | ------------------------------------------------------------------------------- |
| `OIDC_ISSUER_URL`    | The provider's issuer, e.g. `https://auth.example/application/o/proxy-library/` |
| `OIDC_CLIENT_ID`     | The confidential client's ID                                                    |
| `OIDC_CLIENT_SECRET` | Its secret (only in Portainer's environment panel or `.env`, never in the repo) |
| `OIDC_PROVIDER_NAME` | The button's label (default `Authentik`)                                        |

In Authentik, make an OAuth2/OpenID provider (client type **confidential**, a signing key so
tokens are RS256, scopes `openid`, `email` and `profile`) and an application for it, with exactly
one redirect URI (strict): `<APP_URL>/api/auth/callback/authentik`. Use `APP_URL`'s public
address; add `http://localhost:3000/api/auth/callback/authentik` too for development.

How players are linked (nobody is created by signing in; an invite is still needed):

- A signed-in player clicks **Link Authentik** on their Account page. This works whatever email
  either account has.
- Or an admin sets the player's real email under **Admin → Players → Email**. It is then treated
  as verified, and the player's first Authentik sign-in links to them when Authentik's email
  matches. This trusts Authentik to vouch for emails because the owner sets every email there
  and it has no self-enrollment. If self-enrollment is ever turned on, stop using the admin email
  and link from the Account page only.

The app reads Authentik's discovery document lazily on the first Authentik sign-in (and retries
after a brief cooldown if Authentik was still starting up after a host reboot). Passwords are
unaffected while Authentik is down. Admin rights stay with the player's own admin flag; Authentik
groups aren't read.

### Connectors that need a client ID and secret

**Admin → Connectors** makes an OAuth client by hand for a connector that asks for a client ID and
secret (the secret is shown once). Connectors that register themselves can ask for
`client_secret_basic` or `client_secret_post` and are given a secret. Each registration is logged
(message `oauth registration`, scope `oauth`: the reason and the redirect URIs, never a secret)
in the app's logs.

### Reading the logs

The app and the worker write one JSON object per line (design doc 78): `time`, `level`, `scope`
(the part that spoke, like `worker.schedule` or `http`), `message`, and fields. A line written
during a page, action or tool call also says which one (`operation`), its `requestId` and the
player (`userId`). Every server error a player sees is logged once by scope `http` with its
`digest`, the reference the error page shows them. `LOG_LEVEL` (default `info`) sets how much is
written. The worker exits when it can't go on, and Docker starts it again.

```sh
# Errors from the last day, readably (needs jq here):
ssh your-server 'journalctl CONTAINER_NAME=proxylib-stack-app-1 --since "1 day ago" -o cat' |
  grep '^{' | jq -c 'select(.level == "error") | {time, scope, message, operation, digest, error: .error.message}'
# The line for the reference a player quoted:
ssh your-server 'journalctl CONTAINER_NAME=proxylib-stack-app-1 -o cat' | grep '"digest":"1234567890"'
```

### Finding bugs

**Admin → Diagnostics** lists every error the server and worker threw, grouped by where it was
thrown (design doc 78): how often, for how many players, in which builds, the newest stack and the
last 20 occurrences, each with the reference (`digest`) a player may quote. Resolve a group once it is
fixed: if it happens again in a later build it reopens. `APP_BUILD` (the stack sets it to
`IMAGE_TAG`) is how builds are told apart.

For alerts, the app writes one line per error group, not per occurrence, for Grafana or any log
tool to watch: `new error group` and `error group came back` (scope `diagnostics`, level `error`),
and `job failed` with its `job` from the worker.

### Finding what is slow

The app logs a `perf` line (scope `perf`) for any page render, server action, MCP call or tool
call that takes 250 ms or more, runs 15 or more queries, or runs one query shape 5 or
more times (a sign of an N+1 pattern). Each line says how long it took, how many queries it ran,
the statement it repeated most, and how much time went to neither the database nor outbound HTTP
(`otherMs`: JavaScript and rendering). The containers log to the host's journal, which keeps
history across restarts and redeploys. Summarize it per page, call or action:

```sh
scripts/ops/perf-summary.sh              # the last 3 days
scripts/ops/perf-summary.sh "1 day ago"
```

Any single statement that takes 200 ms or more also gets its own `slow query` line (scope
`perf.query`), with its values stripped and the page, call or worker job it ran in. Group them by
statement, from the app and the worker:

```sh
scripts/ops/perf-summary.sh --queries "1 day ago"
```

**Admin → Performance** shows the last 100 operations since the app started, plus Postgres's
top statements when `pg_stat_statements` is on.

### When Postgres warns "collation version mismatch"

After the database image's C library changes, Postgres warns on every connection (in 2026-12 that
was nearly every line the db container wrote) and text indexes may sort wrongly. Rebuild them
while the app keeps running, then record the new version:

```sh
scripts/ops/refresh-collation.sh
```

The database image is pinned (`docker-compose.yml`, `deploy/stack.yml`) so this only happens when
you change it on purpose: after moving to a new Debian release of the image, run the script once.

### Backups

If your server runs **Ofelia** (a job scheduler for Docker), it reads the backup job from labels on the `db` container (when Ofelia
starts, so restart it after changing them): every night at 10:30 UTC (change the schedule in `deploy/stack.yml` to suit your time zone), a
compressed dump (`pg_dump -Fc`) goes into the `backups` volume, and dumps older than 14
days are deleted. The volume is on the server's own disk, so copy a backup elsewhere now and then:

```sh
ssh your-server 'docker run --rm -v proxylib-stack_backups:/backups alpine ls -l /backups'
ssh your-server 'docker run --rm -v proxylib-stack_backups:/backups alpine cat /backups/proxy-library-2026-10-01.dump' > proxy-library-2026-10-01.dump
```

**Restore** a dump (this replaces the current database):

```sh
ssh your-server 'docker exec proxylib-stack-db-1 pg_restore -U tcg -d tcg --clean --if-exists /backups/proxy-library-2026-10-01.dump'
```
