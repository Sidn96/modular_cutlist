# Production environment

Every variable is validated at start-up by `apps/api/src/config/env.ts`; the API exits with a clear message instead of
running half-configured. Values live in `/etc/panelura/api.env` on the host (mode 600, owned by root), never in git.

## Environments

| | development | test | staging | production |
|---|---|---|---|---|
| `NODE_ENV` | development | test | **production** | production |
| `APP_ENV` | development | test | staging | production |
| Email | `log` allowed | `memory` | `resend`/`smtp` required | `resend`/`smtp` required |
| Storage | `local` | `local` | `s3` required | `s3` required |
| Razorpay | optional, test keys | fake provider | **test keys only** (`rzp_test_`) | **live keys only** (`rzp_live_`) |
| Origin | http allowed | — | https required | https required |
| Database | local | `panelura_test` (reset each run) | separate database | separate database |

Staging runs with `NODE_ENV=production` so it exercises exactly the production code paths, with `APP_ENV=staging`
selecting test-mode payments. Use separate databases, buckets, Razorpay webhooks and email domains/keys per environment.

## Variables

| Variable | Required in prod | Secret | Purpose |
|---|---|---|---|
| `NODE_ENV`, `APP_ENV` | yes | no | see above |
| `PORT` | no (4000) | no | API port on the internal network |
| `APP_ORIGIN` | yes, https | no | Public origin; used for CORS, cookies and links in emails |
| `DATABASE_URL` | yes | yes | Runtime role `panelura_app` (no table ownership; RLS applies) |
| `DATABASE_URL_MIGRATE` | yes | yes | Owner role, used only by migrations and operator scripts |
| `SESSION_SECRET` | yes, ≥32 random chars | yes | Signs cookies. `openssl rand -base64 48` |
| `AUTH_RATE_LIMIT_PER_MIN` | no (10) | no | Per-IP limit on sign-in, register, reset |
| `INVITE_ACCEPT_RATE_LIMIT_PER_MIN` | no (10) | no | Per-IP limit on accepting team invites |
| `STORAGE_DRIVER=s3`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | yes | keys yes | Export files (private bucket; downloads are short-lived signed URLs) |
| `EMAIL_DRIVER`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` or `SMTP_URL`, `EMAIL_FROM` | yes | keys yes | See EMAIL_SETUP.md |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_*` | yes | secret + webhook secret | See RAZORPAY_SETUP.md |

Compose also reads `SITE_ADDRESS` (the public hostname, for Caddy's automatic HTTPS), `POSTGRES_USER` and
`POSTGRES_PASSWORD` from the `--env-file` given on the command line.

## Secrets handling
- Generate secrets on the server or in a password manager; paste them directly into the env file over SSH. Do not send them through chat, tickets or email.
- Rotate `SESSION_SECRET` by deploying a new value (signs everyone out). Rotate Razorpay/Resend keys in their dashboards, update the env file, restart.
- The frontend bundle contains no secrets; the Razorpay key id is delivered by the API at checkout time.
- Logs redact cookies and authorization headers; tokens and verification links are never logged.

## Operator access
Platform admins are granted from the server, never from the UI:
```bash
pnpm --filter @panelura/api admin:grant owner@yourdomain.in
```
(`--revoke` removes it.) Admin endpoints return 404 to everyone else.
