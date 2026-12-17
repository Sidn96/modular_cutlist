# Go-live checklist

Tick only with evidence (date, who, link/screenshot). Items marked ✅ are done and verified locally on 2026-12-17.

## Code and tests
- [x] ✅ Rust fmt, clippy `-D warnings`, 52 tests
- [x] ✅ Typecheck (api, web), API 128 tests, web 19 tests, web production build, `pnpm audit --prod` clean
- [x] ✅ Playwright core flows (Free restrictions, Basic/Professional exports) in Chrome
- [ ] Playwright against staging
- [ ] Razorpay test-mode E2E (`E2E_RAZORPAY_TEST=1`)

## Infrastructure
- [ ] Domain + DNS, TLS issued by Caddy
- [ ] Production Postgres 17 with automated backups / PITR
- [ ] Restore drill on a production backup (local drill ✅ passed)
- [ ] Private S3/R2 bucket, scoped key
- [ ] `/etc/panelura/api.env` filled, mode 600; API starts (config validation passes)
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
- [ ] Terms, privacy, refund policy, contact page published and linked in the footer
- [ ] Operator account granted (`admin:grant`); admin console reachable
- [ ] Support inbox monitored (priority support promised on Professional/Workshop)
