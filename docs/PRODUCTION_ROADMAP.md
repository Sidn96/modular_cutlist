# Production roadmap

## Stage 1 — External configuration (owner, ~1–2 weeks)
1. Domain, hosting VM or PaaS, managed Postgres with PITR, R2/S3 bucket.
2. Resend account + domain DNS (SPF/DKIM/DMARC); verify Gmail/Outlook delivery.
3. Razorpay: account activation (KYC), policy pages live, test keys + plans + webhook on staging.
4. Legal pages: terms, privacy, refund/cancellation, contact; GST decision and invoice format with an accountant.
5. Monitoring: uptime on `/readyz`, log shipping, 5xx alerting.

## Stage 2 — Staging acceptance
1. Deploy staging (`APP_ENV=staging`, test keys). Restore drill on the staging database.
2. Run every scenario in RAZORPAY_SETUP.md §2 and the GO_LIVE_CHECKLIST manually; run Playwright against staging (wire `PLAYWRIGHT_BASE_URL`).
3. Fix what breaks. Re-run the full suite.

## Stage 3 — Production
1. Live keys/plans/webhook (owner), production env, first deploy, smoke test, one authorised real subscription then cancel.
2. Soft launch to a few workshops; watch Admin → Overview daily.

## Stage 4 — Product depth (after launch)
Drawers and hardware calculation, wall/tall units and wardrobes, multi-cabinet rooms, offcut reuse in nesting, PDF tax
invoices and refund sync, CAM-tested DXF with drilling layers.
