# Deployment

**Status: not deployed.** No staging or production host exists yet. The layout below (`infrastructure/docker/compose.prod.yml`)
builds and its parts are tested individually, but it has not been run end to end on a server.

## Layout (single host)
- **web** — Caddy: serves the built SPA, automatic HTTPS for `SITE_ADDRESS`, proxies `/v1/*` (API, webhooks) to the API
  on the internal network so cookies stay first-party. Sends CSP (allows only Razorpay Checkout as a third party), HSTS,
  `nosniff`, strict referrer policy, `frame-ancestors 'none'`.
- **api** — Node 22, non-root, Fastify. Validates its configuration at start and refuses mock providers in production.
  Health: `/healthz` (process), `/readyz` (database + engine version).
- **postgres** — 17, not published to the host. (A managed database is preferred; see DATABASE_BACKUP_AND_RESTORE.md.)
- **migrate** — one-off: `docker compose --profile migrate run --rm migrate`.

Only ports 80/443 are public. Postgres and the API are reachable only on the compose network.

## First deploy (staging first, then production)
Step-by-step for staging, with env templates, `scripts/deploy.sh` and the acceptance checklist: **STAGING.md**.
The manual steps below are what `deploy.sh` automates.

1. **Host**: a small VM (2 vCPU / 4 GB is enough to start), Docker + compose plugin, firewall allowing 22/80/443 only, SSH keys, unattended security updates.
2. **DNS**: `A`/`AAAA` record for `SITE_ADDRESS` → host. Caddy obtains the certificate on first start.
3. **Database**: managed Postgres 17 (preferred) or the compose service. Create the owner role (migrations) and `panelura_app`
   (runtime login, no ownership). Set up backups and run a restore drill (DATABASE_BACKUP_AND_RESTORE.md).
4. **Storage**: private S3-compatible bucket (Cloudflare R2 recommended for India egress cost), key scoped to that bucket.
5. **Email**: Resend domain verified with SPF/DKIM/DMARC (EMAIL_SETUP.md).
6. **Payments**: Razorpay test keys on staging, live keys on production only (RAZORPAY_SETUP.md).
7. **Config**: write `/etc/panelura/api.env` (PRODUCTION_ENVIRONMENT.md) and `/etc/panelura/prod.env` (`SITE_ADDRESS`, `POSTGRES_*`), mode 600.
8. **Build and migrate**:
   ```bash
   docker compose --env-file /etc/panelura/prod.env -f infrastructure/docker/compose.prod.yml build
   docker compose --env-file /etc/panelura/prod.env -f infrastructure/docker/compose.prod.yml --profile migrate run --rm migrate
   docker compose --env-file /etc/panelura/prod.env -f infrastructure/docker/compose.prod.yml up -d
   ```
9. **Smoke test**: `/readyz`; register with a real inbox; verify email; create a project; export CSV/PDF/DXF on a paid
   test plan; subscribe with a Razorpay test card (staging); check Admin → Overview, Webhooks, Email log.
10. **Operator**: from a checkout of the same release with `DATABASE_URL_MIGRATE` pointing at the database, run `pnpm --filter @panelura/api admin:grant you@domain` (the runtime image does not include operator scripts).
11. Run the Playwright suite against staging: Actions → **Staging end-to-end**, or `PLAYWRIGHT_BASE_URL=https://staging.panelura.com pnpm --filter @panelura/web e2e`.

## Releases
- CI (`.github/workflows/ci.yml`) must be green: Rust fmt/clippy/tests, WASM build, typecheck, API + web tests, web build, dependency audit.
- `scripts/deploy.sh staging|production` takes a backup, then migrates (forward-only), then `up -d`, then checks `/readyz`. Migrations that drop or rename columns ship in two releases.
- Rollback: redeploy the previous image tag. A rollback across a migration needs a restore; avoid by keeping migrations additive.

## Monitoring (not yet set up — go-live blocker)
- Uptime check on `https://<host>/readyz` every minute with alerting (e.g. Better Stack, UptimeRobot).
- Error tracking: none integrated. At minimum ship API logs (JSON, with `reqId`) to a log service and alert on 5xx rate.
- Daily look at Admin → Overview: past-due workspaces, failed webhooks, failed emails, failed exports.
