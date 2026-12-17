# Go-live checklist

Tick only with evidence (date, who, link/screenshot). Items marked ✅ are done and verified locally on 2026-12-17.

## Code and tests
- [x] ✅ Rust fmt, clippy `-D warnings`, 63 tests
- [x] ✅ Typecheck (contracts, api, web), contracts 7, API 132, web 27 tests, web production build, `pnpm audit --prod` clean
- [x] ✅ Playwright core flows (Free restrictions, Basic/Professional exports) in Chrome
- [ ] Playwright against staging (Actions → Staging end-to-end; STAGING.md)
- [ ] Razorpay test-mode E2E (`E2E_RAZORPAY_TEST=1`)

## Infrastructure
- [ ] Domain + DNS, TLS issued by Caddy
- [ ] Production Postgres 17 with automated backups / PITR
- [ ] Restore drill on a production backup (local drill ✅ passed)
- [ ] Private S3/R2 bucket, scoped key
- [ ] `/etc/panelura/<env>.api.env` and `<env>.compose.env` filled from `infrastructure/deployment/*.example`, mode 600; `scripts/deploy.sh staging` passes its smoke test
- [ ] Staging acceptance checklist in STAGING.md complete
- [ ] Uptime monitor + alerting; log shipping

## Email
- [ ] Resend domain verified; SPF, DKIM, DMARC pass in a Gmail "Show original"
- [ ] Resend webhook configured; Email log shows `delivered`
- [ ] Verification, reset and invite emails received and links work on mobile

## Payments
- [ ] Razorpay account activated (KYC); policy pages live
- [ ] Test mode: subscribe, webhook processed, invoice once, failed payment → retry, halt → recover, cancel at period end, upgrade, downgrade
- [ ] Live keys, live plans (`razorpay:plans` check passes), live webhook — production env only
- [ ] One authorised real subscription verified and cancelled

## Product and legal
- [ ] Prices confirmed GST-inclusive (or changed) by the owner
- [x] ✅ Terms, privacy, refund, delivery and contact pages drafted and linked in the footer and on Register/Billing
- [ ] Business name, address, jurisdiction city, grievance officer set (`VITE_LEGAL_*`); Draft banner gone
- [ ] Legal pages reviewed by a lawyer
- [ ] Operator account granted (`admin:grant`); admin console reachable
- [ ] Support inbox monitored (priority support promised on Professional/Workshop)
- [ ] Private beta: ≥ 5 workshops finished a real job, 0 open cut-list errors (BETA_PLAYBOOK.md)
