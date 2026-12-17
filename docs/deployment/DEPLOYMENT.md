# Deployment

**Nothing has been deployed yet.** This describes the intended single-host layout (`infrastructure/docker/compose.prod.yml`), which has not been run end to end.

- **web**: Caddy serving the built SPA with automatic HTTPS, proxying `/v1/*` to the API on the internal network (same origin, first-party cookies), strict CSP.
- **api**: Node 22, runs as non-root, `NODE_ENV=production` refuses `local` storage and `log` email.
- **postgres**: not published to the host.
- **migrate**: one-off profile, `docker compose --profile migrate run --rm migrate`.

## Before the first production deploy
1. Managed or self-hosted PostgreSQL with automated daily backups **and a tested restore**. Create the owner role (migrations) and `cutlist_app` (runtime, no table ownership).
2. S3-compatible bucket (Cloudflare R2 recommended for INR egress costs) and SMTP provider credentials.
3. Razorpay account: plans created, webhook URL `https://<host>/v1/webhooks/razorpay`, secret in env.
4. Fill `/etc/cutlist/api.env` from `.env.example` on the host (never in git).
5. Deploy to a staging host first; run the Playwright flow against it.

## Migrations
Forward-only, reviewed SQL in `apps/api/prisma/migrations`. Take a backup before `migrate deploy`. Destructive changes ship in two releases (stop using → drop).
