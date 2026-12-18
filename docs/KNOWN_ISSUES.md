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
| 7 | Medium | Product | Base, wall, tall, drawer, wardrobe and blind-corner cabinets, laminate finishes, room layout (1–3 walls) and multi-cabinet projects exist (engine 0.5.0). Not yet: L-shaped (diagonal) corner carcasses, corner carousels, lofts, sliding doors, glass shutters, edge-band colour per panel. Drawer boxes use the carcass board (many shops use 12 mm). Acrylic, PU and veneer are entered as laminate materials (≤ 3 mm); there is no separate paint/PU process costing. Laminate thickness is not added to board thickness in the 3D model or part sizes. | Build what beta workshops ask for (BETA_PLAYBOOK.md). |
| 8 | Medium | Entitlements | 3D view gating is client-side. The geometry is the user's own design data, computed in their browser, so nothing paid is leaked, but a determined Free user could render it. | Accepted; documented. |
| 9 | Medium | Manufacturing | DXF has outlines only (no drilling/grooves), validated by parser, not by CAM import or a machine cut. | Test with target CAM packages before marketing CNC workflows. |
| 10 | Medium | Testing | `PLAYWRIGHT_BASE_URL` and a manual *Staging end-to-end* workflow exist but have not run (no staging yet). Razorpay E2E skipped without test keys. Firefox/Safari not run. | Run after the first staging deploy (STAGING.md). |
| 11 | Fixed | Nesting | Inventory offcuts can now be nested first (Professional+, "Use offcuts in stock"), and "Mark revision as cut" adds the new offcuts to inventory. Offcuts are used only when they save whole sheets; the saving shown is sheets avoided × sheet price. | — |
| 12 | Fixed | Security | Invite-accept rate limit is now configurable (`INVITE_ACCEPT_RATE_LIMIT_PER_MIN`). | — |
| 13 | Low | Performance | Web bundle: main 594 kB (180 kB gz), 3D chunk 953 kB (252 kB gz, lazy-loaded). | Split further if mobile metrics demand it. |
| 14 | Low | Admin | MRR is an estimate from plan prices of active subscriptions, not Razorpay settlements. | Labelled "est." in the UI. |
| 15 | Low | Accessibility | Keyboard focus styles, labels and reduced motion are in place; no full audit with a screen reader was done. | Audit before launch marketing. |
| 16 | Medium | Privacy | No self-serve account deletion; the privacy policy promises deletion within 30 days of an emailed request, done by the operator. | Add a delete-account flow. |
| 17 | Low | Product | Hardware prices are set per cabinet, not in a workspace catalog; edge band thickness on the BOM is shown only for single-cabinet projects. | Workspace hardware catalog. |
| 18 | Fixed | CI | `pnpm -r test` failed on the contracts package (no tests → vitest exit 1), so CI would never have passed; CI also did not run on `development`. Contracts tests added; CI runs on `development`. | — |
| 19 | Fixed | Operations | `/readyz` and `/healthz` were not proxied by Caddy, so the SPA answered 200 and an uptime monitor could never see an API outage. | — |
| 20 | Medium | Room layout | Windows, doors and other openings are recorded on walls but cabinets are not moved around them; the editor does not warn when a wall unit covers a window. Corners are checked in the editor (blind-panel warning) but the engine does not refuse a clash. Side runs always start at the corner; there is no free-standing island. | Next layout iteration. |
| 21 | Medium | Site measure | Measurements stay in the phone's browser storage (`/measure`), are not synced to the account and are lost if the browser's data is cleared. Offline use needs the app to have been opened once online in production (service worker); never tested on a real phone or on iOS Safari. Creating a project needs network and sign-in. | Sync sites to the account; test on Android Chrome and iOS Safari. |
| 22 | Low | Labels | Label sizes match common A4 sheets (24-up 70×37 mm, 65-up 38.1×21.2 mm) and 100×50 mm thermal rolls, but have not been printed on real label stock; printer margins vary. QR links open the part only for signed-in team members. | Print-test on the sheets workshops buy. |
