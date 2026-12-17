# Known issues and gaps

Severity: **Blocker** (must fix before charging customers), **High**, **Medium**, **Low**. Nothing here is hidden from the final report.

| # | Severity | Area | Issue | Plan |
|---|---|---|---|---|
| 1 | Blocker | Payments | Razorpay has never been exercised against the real API (test or live). All billing tests use an in-process fake that follows Razorpay's documented contract. | Configure test keys/plans/webhook on staging and run the scenarios in RAZORPAY_SETUP.md §2. |
| 2 | Blocker | Email | No real provider is configured; Resend driver and webhook verification are unit-tested only. SPF/DKIM/DMARC not set up (no domain yet). | EMAIL_SETUP.md. |
| 3 | Blocker | Infrastructure | No hosting, domain, TLS, S3 bucket, production database or backups exist. Compose layout not run end to end. | DEPLOYMENT.md. |
| 4 | Blocker | Operations | No uptime monitoring, error tracking or alerting. | DEPLOYMENT.md § Monitoring. |
| 5 | Blocker | Legal/tax | Terms of service, privacy policy, refund policy and GST registration/invoice format not written or confirmed. Razorpay activation requires the policy pages. Prices assumed GST-inclusive (ADR 0011) — needs the owner's confirmation. | Owner + accountant. |
| 6 | High | Billing | Refunds and disputes from Razorpay are not synced; invoices are not PDF tax invoices. | Next billing iteration. |
| 7 | High | Product | Only a single base cabinet type. Drawers, wall/tall units, wardrobes, rooms/multi-cabinet projects and hardware (hinges, slides, shelf pins) are not implemented. | Roadmap. |
| 8 | Medium | Entitlements | 3D view gating is client-side. The geometry is the user's own design data, computed in their browser, so nothing paid is leaked, but a determined Free user could render it. | Accepted; documented. |
| 9 | Medium | Manufacturing | DXF has outlines only (no drilling/grooves), validated by parser, not by CAM import or a machine cut. | Test with target CAM packages before marketing CNC workflows. |
| 10 | Medium | Testing | Razorpay E2E test is skipped without test keys; Playwright targets localhost only (no `PLAYWRIGHT_BASE_URL`). Firefox/Safari not run. | Wire base URL; add browsers in CI. |
| 11 | Medium | Nesting | Offcuts in inventory are not used as stock by the nesting engine. | Roadmap. |
| 12 | Low | Security | `/v1/invites/accept` rate limit is fixed at 10/min (not configurable like other auth routes). | Minor. |
| 13 | Low | Performance | Web bundle: main 535 kB (164 kB gz), 3D chunk 953 kB (252 kB gz, lazy-loaded). | Split further if mobile metrics demand it. |
| 14 | Low | Admin | MRR is an estimate from plan prices of active subscriptions, not Razorpay settlements. | Labelled "est." in the UI. |
| 15 | Low | Accessibility | Keyboard focus styles, labels and reduced motion are in place; no full audit with a screen reader was done. | Audit before launch marketing. |
