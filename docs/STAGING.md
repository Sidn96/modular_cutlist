# Staging runbook — staging.panelura.com

Staging runs the same build as production with **test** Razorpay keys, a real email provider and its own database and
bucket. Nothing on staging moves real money. Production stays off until every acceptance check below has evidence.

## What you need first (owner)
| Item | Where | Notes |
|---|---|---|
| Server | Any VPS with Docker (2 vCPU / 4 GB), or a machine at home via Cloudflare Tunnel | Firewall: 22 only with a tunnel; 22/80/443 otherwise |
| Database | Managed Postgres 17 (preferred) or the bundled `postgres` service | Separate database `panelura_staging` |
| Bucket | Cloudflare R2 `panelura-staging-exports` | API token scoped to that bucket |
| Email | Resend with `mail.panelura.com` verified | docs/EMAIL_SETUP.md |
| Payments | Razorpay **test mode** keys, 4 test plans, webhook | docs/RAZORPAY_SETUP.md |
| DNS | `staging.panelura.com` → server (A record), or a Tunnel public hostname | Cloudflare dashboard |

Secrets go straight from each provider's dashboard into the server's env files. Never paste them into chat, tickets or git.

## First deploy
1. On the server: install Docker, clone the repository, check out the release (`git checkout <tag or commit>`).
2. Create the env files from the templates and lock them down:
   ```bash
   sudo mkdir -p /etc/panelura
   sudo cp infrastructure/deployment/staging.compose.env.example /etc/panelura/staging.compose.env
   sudo cp infrastructure/deployment/staging.api.env.example /etc/panelura/staging.api.env
   sudo chmod 600 /etc/panelura/*.env
   sudoedit /etc/panelura/staging.api.env    # fill every <...> value
   ```
3. Database roles (managed Postgres): create the owner role `panelura` (used only by migrations) and the runtime login
   `panelura_app` (no ownership), as in docs/DEPLOYMENT.md step 3. Put both URLs in `staging.api.env`.
4. Deploy: `scripts/deploy.sh staging`. It builds, starts the database, **backs up before migrating**
   (`/var/backups/panelura/staging`, newest 14 kept), migrates forward-only, starts the stack and waits for `/readyz`.
5. Operator account: from a checkout of the same release with `DATABASE_URL_MIGRATE` set, run
   `pnpm --filter @panelura/api admin:grant you@yourdomain`.
6. Razorpay plans: `pnpm --filter @panelura/api razorpay:plans` (checks the four plan ids against the test account).

### Without a public IP: Cloudflare Tunnel
Create a tunnel in Cloudflare Zero Trust → Networks → Tunnels, add the public hostname `staging.panelura.com` →
`http://web:80`, then in `staging.compose.env` set `SITE_ADDRESS=:80` and `TUNNEL_TOKEN=<token>`. `deploy.sh` adds the
`tunnel` profile automatically when a token is present. Close ports 80/443 on the firewall.

A `staging.konkaniva.<domain>` hostname on the existing Cloudflare zone works the same way if `panelura.com` DNS is not
ready yet; set `APP_ORIGIN` to match, since share links and email links use it.

## Acceptance checklist (record date, person and evidence for each)
**Smoke**
- [ ] `https://staging.panelura.com/readyz` returns `{"ok":true,...}`; response headers include `X-Robots-Tag: noindex, nofollow`
- [ ] Legal pages load from the footer; the draft banner is gone once the business details are filled in

**Email (real inboxes)**
- [ ] Register with a Gmail and an Outlook address: verification email arrives in the inbox (not spam), link works on a phone
- [ ] Gmail → Show original: SPF, DKIM and DMARC all `PASS`
- [ ] Password reset and team invite emails arrive; Admin → Email log shows `delivered`

**Payments (Razorpay test mode, test cards and UPI only)**
- [ ] Every scenario in RAZORPAY_SETUP.md §2: subscribe, webhook processed, one invoice, failed payment → retry,
      halt → recover, cancel at period end, upgrade, downgrade
- [ ] Admin → Webhooks shows every event processed, none failed

**Product**
- [ ] A 3-cabinet project (base with drawer, wall, wardrobe): cut list, sheets, BOM with hardware, PDF, CSV, DXF
- [ ] Share link opened on a phone from WhatsApp shows the project read-only

**Operations**
- [ ] Restore drill on a staging backup: `scripts/restore-check.sh <dump>` prints `RESTORE CHECK PASSED`
- [ ] Uptime monitor on `/readyz` alerts the owner's phone when the API container is stopped
- [ ] Playwright: GitHub → Actions → **Staging end-to-end** → Run workflow (or locally
      `PLAYWRIGHT_BASE_URL=https://staging.panelura.com PW_CHANNEL=chromium pnpm --filter @panelura/web e2e`).
      Test signups use `delivered+…@resend.dev` so they never bounce.

## Releasing to staging
Merge to `development`, wait for CI to pass, then on the server: `git pull && scripts/deploy.sh staging`, then run the
Staging end-to-end workflow.
