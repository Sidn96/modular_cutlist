# Known issues and gaps

Severity: **Blocker** (must fix before charging customers), **High**, **Medium**, **Low**. Nothing here is hidden from the final report.

| # | Severity | Area | Issue | Plan |
|---|---|---|---|---|
| 1 | Blocker | Payments | Razorpay has never been exercised against the real API (test or live). All billing tests use an in-process fake that follows Razorpay's documented contract. | Configure test keys/plans/webhook on staging and run the scenarios in RAZORPAY_SETUP.md §2. |
| 2 | Blocker | Email | No real provider is configured; Resend driver and webhook verification are unit-tested only. SPF/DKIM/DMARC not set up (no domain yet). | EMAIL_SETUP.md. |
| 3 | Blocker | Infrastructure | No hosting, domain, TLS, S3 bucket, production database or backups exist. Compose layout not run end to end. | DEPLOYMENT.md. |
| 4 | Blocker | Operations | No uptime monitoring, error tracking or alerting. | DEPLOYMENT.md § Monitoring. |
| 5 | Blocker | Legal/tax | Terms, privacy, refund, delivery and contact pages are drafted and linked (`/terms` …), but show a **Draft** banner until the business name, address, jurisdiction city and grievance officer are set (`VITE_LEGAL_*`), and have not been reviewed by a lawyer. GST registration/invoice format not confirmed; prices assumed GST-inclusive (ADR 0011). | Owner fills details; lawyer + accountant review. |
| 6 | High | Billing | Refunds and disputes from Razorpay are not synced; invoices are not PDF tax invoices. | Next billing iteration. |
| 7 | Medium | Product | Base, wall, tall, drawer and wardrobe cabinets, hardware and multi-cabinet projects exist (engine 0.4.0). Not yet: corner units, lofts, sliding doors, glass shutters, laminate/edge colour per panel, room layout. Drawer boxes use the carcass board (many shops use 12 mm). | Build what beta workshops ask for (BETA_PLAYBOOK.md). |
| 8 | Medium | Entitlements | 3D view gating is client-side. The geometry is the user's own design data, computed in their browser, so nothing paid is leaked, but a determined Free user could render it. | Accepted; documented. |
| 9 | Medium | Manufacturing | DXF has outlines only (no drilling/grooves), validated by parser, not by CAM import or a machine cut. | Test with target CAM packages before marketing CNC workflows. |
| 10 | Medium | Testing | `PLAYWRIGHT_BASE_URL` and a manual *Staging end-to-end* workflow exist but have not run (no staging yet). Razorpay E2E skipped without test keys. Firefox/Safari not run. | Run after the first staging deploy (STAGING.md). |
| 11 | Medium | Nesting | Offcuts in inventory are not used as stock by the nesting engine. | Roadmap. |
| 12 | Fixed | Security | Invite-accept rate limit is now configurable (`INVITE_ACCEPT_RATE_LIMIT_PER_MIN`). | — |
| 13 | Low | Performance | Web bundle: main 535 kB (164 kB gz), 3D chunk 953 kB (252 kB gz, lazy-loaded). | Split further if mobile metrics demand it. |
| 14 | Low | Admin | MRR is an estimate from plan prices of active subscriptions, not Razorpay settlements. | Labelled "est." in the UI. |
| 15 | Low | Accessibility | Keyboard focus styles, labels and reduced motion are in place; no full audit with a screen reader was done. | Audit before launch marketing. |
| 16 | Medium | Privacy | No self-serve account deletion; the privacy policy promises deletion within 30 days of an emailed request, done by the operator. | Add a delete-account flow. |
| 17 | Low | Product | Hardware prices are set per cabinet, not in a workspace catalog; edge band thickness on the BOM is shown only for single-cabinet projects. | Workspace hardware catalog. |
| 18 | Fixed | CI | `pnpm -r test` failed on the contracts package (no tests → vitest exit 1), so CI would never have passed; CI also did not run on `development`. Contracts tests added; CI runs on `development`. | — |
| 19 | Fixed | Operations | `/readyz` and `/healthz` were not proxied by Caddy, so the SPA answered 200 and an uptime monitor could never see an API outage. | — |
