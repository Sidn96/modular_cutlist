# Panelura — Final production report

_The product was built as "OXIRA" and renamed Panelura on 2026-12-17 (domain panelura.com); oxira domains were all registered by others._

_Date: 2026-12-17 · Version 0.3.0 · Prepared from commands actually run on the development machine._

## A. Executive summary
The application is functionally complete for its current scope: one cabinet type designed in the browser, nested into
sheets at three levels, priced, and exported as CSV, PDF and DXF. It also has five-tier plans enforced by the backend, a
Razorpay subscription lifecycle, transactional email that reports what really happened, an admin console, and the Panelura
design system across every page. Every automated check passes.

Nothing has been verified against real external services: no Razorpay account (test or live), no email provider, no
domain, host, production database, backups or monitoring exist. Payment and email delivery are critical gates and are
incomplete, so the decision is **NOT READY FOR PRODUCTION** (section M). The remaining work is mainly external
configuration followed by staging acceptance, set out in PRODUCTION_ROADMAP.md.

## B. Implementation report
- **Engine 0.3.0**: nesting levels (basic 1 strategy, standard 6, advanced 30); DXF R12 export in mm with SHEET/CUT/LABEL layers and closed polylines.
- **Plans**: single source of truth `packages/contracts/src/plans.ts`; five tiers at the official prices; fair-use ceilings on "unlimited".
- **Enforcement (API)**: project and member limits under advisory locks; export formats per plan; Starter DXF quota of 20/month; monthly export ceiling; nesting level capped server-side; tiered inventory (read / stock / offcuts); member limit rechecked when an invite is accepted.
- **Billing**: Razorpay plans checked for amount, currency and period before checkout. Checkout records link workspaces to subscriptions. Signature verification and a server-side fetch run before any access change. Webhooks are idempotent, stored, ordered and reprocessable. State machine covers authenticated → active → past_due → halted → recovery, with cancel at period end or immediately, upgrade now and downgrade at cycle end. Invoices are deduplicated by payment and show the GST split. Billing emails are sent.
- **Email**: Resend and SMTP drivers; branded templates; `email_messages` delivery log; Svix-verified delivery webhooks; truthful UI states; resend cooldown; single-use, atomic links that invalidate older ones; change password signs out other sessions; welcome email.
- **Admin**: overview (counts, plan and status mix, past-due, MRR estimate, failures), health, users, workspaces, suspension with reason and audit, webhook log with reprocess, email log, audit, export failures. Operator rights are granted only by a server-side script.
- **Security and operations**: environment separation (staging only accepts test keys, production only live keys, production refuses mock providers); request IDs; suspended accounts and workspaces; CSP allowing only Razorpay; HSTS; backup and restore-drill scripts.
- **Frontend**: Precision Futurism tokens, Inter Variable, tabular numbers, glass limited to chrome. Pages: landing, pricing, billing with Razorpay Checkout, admin, profile with change password, editor with 3D gate and nesting-level control, exports with DXF, tiered inventory.

## C. Defect report
| Defect | Found in | Resolution |
|---|---|---|
| "We sent you a link" shown even when no email was sent | baseline | UI derives text from recorded delivery state |
| Token double-use possible under concurrency | baseline | atomic `updateMany` claim; concurrent test |
| Old verification and reset links stayed valid after resend | baseline | older unused tokens invalidated |
| Member limit bypass when accepting invites concurrently | baseline | limit rechecked at acceptance |
| Plan limits didn't match the business table; Professional promised non-existent DXF | baseline | new plan table, DXF implemented |
| A wrong Razorpay plan id could charge a wrong price | baseline | plan amount/currency/period check before checkout |
| Late webhook for an abandoned checkout could change the plan | baseline | `billing_checkouts` link and supersede logic |
| Server-initiated syncs marked real webhooks as stale (introduced and fixed during this phase) | new code | server fetches don't advance `lastEventAt` |
| Generated enum migration would fail on existing rows | migration | rewritten as `RENAME VALUE` + `ADD VALUE` |
| Memory-mailer id collisions across app instances in tests | tests | random UUIDs |
| Auth rate limit made the test suite flaky | tests | `AUTH_RATE_LIMIT_PER_MIN` setting |
| CSP would have blocked Razorpay Checkout | infra | `script-src`/`frame-src`/`connect-src` for Razorpay only |

## D. Testing report
Commands run on 2026-12-17 after the final code change:

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | 52 passed, 0 failed (3 + 18 + 5 + 20 + 6) |
| `pnpm wasm` | built (engine 0.3.0, served by the running API: `/readyz` → `"engine":"0.3.0"`) |
| `pnpm typecheck` | api and web pass |
| `pnpm --filter @panelura/api test` | **10 files, 128 passed**, 0 failed (needs the local `panelura_test` database, which is reset each run) |
| `pnpm --filter @panelura/web test` | 6 files, 19 passed |
| `pnpm --filter @panelura/web build` | pass (main 535 kB / 164 kB gz; 3D chunk lazy) |
| `pnpm audit --prod --audit-level high` | no known vulnerabilities |
| `npx playwright test` (local Chrome) | 2 passed, **1 skipped** (Razorpay test-mode flow needs real test keys) |
| `scripts/backup.sh` + `scripts/restore-check.sh` (local) | RESTORE CHECK PASSED (row counts match on all 23 tables) |

Failures fixed during the run: an E2E assertion expected outdated validation text, and the backup scripts needed `PGBIN`.
Manual browser checks in Chrome: landing; pricing (the comparison table text matches the specification cell for cell); registration with `?plan=` continuing to billing; Free editor (3D locked, exports disabled, nesting options capped); server 402s for a second project and a CSV export; a Professional DXF download (9 CUT outlines); 3D rendering; admin overview; materials, team and projects pages.
Not run: Firefox, Safari, mobile devices, load tests, a screen-reader audit.

## E. Authentication report
Registration, sign-in, sign-out, sessions (30-day server sessions with httpOnly cookies and a CSRF header), email verification
(72 h, single use), password reset (1 h, single use, signs out everywhere), change password (signs out other sessions),
suspension (blocks sign-in and drops sessions), and per-IP rate limits. All are covered by `auth.test.ts` and
`email.test.ts`; registration and verification state were also checked in the browser. Passwords use argon2id. Not done: 2FA, SSO.

## F. Email report
- Provider: Resend (recommended) or SMTP. **No account is configured**, so no real email has been sent. In development the `log` driver writes links to the server log, and the UI says exactly that.
- DNS still needed on the sending domain: SPF, DKIM and DMARC (EMAIL_SETUP.md).
- Actual delivery results: none. The Resend driver, error classification and Svix webhook verification are unit-tested with fakes.
- Blockers: a domain, a Resend account and API key, a webhook secret, and an inbox test on Gmail and Outlook.

## G. Pricing and entitlement report
| | Free | Basic | Starter | Professional | Workshop |
|---|---|---|---|---|---|
| Price/month (GST incl.) | ₹0 | ₹399 | ₹999 | ₹2,499 | ₹5,999 |
| Projects | 1 | 3 | 10 | Unlimited (fair use 1,000) | Unlimited (fair use 1,000) |
| 3D | — | ✓ | ✓ | ✓ | ✓ |
| PDF / CSV | — | ✓ | ✓ | ✓ | ✓ |
| Nesting | basic | basic | optimized | advanced | advanced |
| DXF | — | — | 20/month | full | full |
| Inventory | — | — | basic (stock) | full (offcuts, reservations) | full |
| Members | 1 | 1 | 1 | 3 | 10 |
| Priority support | — | — | — | ✓ | ✓ |

The backend computes the effective plan from subscription status and enforces every row except 3D. The 3D view is gated in
the client because the geometry is the user's own data, computed in their browser (KNOWN_ISSUES #8). Covered by 28
entitlement tests and the E2E suite. Downgrades never delete data. **The owner must confirm** that these prices include GST.

## H. Razorpay report
- Mapping: `RAZORPAY_PLAN_BASIC/STARTER/PROFESSIONAL/WORKSHOP`, each checked against the plan table (amount, INR, monthly, interval 1) before every checkout. `razorpay:plans` creates and checks the plans.
- Integration: official Checkout script with `subscription_id`. The signature is verified against the stored subscription id, then the server fetches the subscription before granting access.
- Webhooks: raw-body HMAC, deduplication by event id, stored payload (normalized, no card data), transactional apply, stale-event protection, 500 on failure so Razorpay retries, admin reprocess.
- Test results: 22 billing tests against a contract-level fake (activation for every plan, forged signatures, cross-tenant attempts, amount mismatch, duplicate charges, past_due → halted → recovery, out-of-order events, cancel, expiry, upgrade, downgrade, UPI change refusal).
- Live readiness: **not verified**. Needs Razorpay account activation (KYC and policy pages), test keys, plans and a webhook on staging; the test scenarios in RAZORPAY_SETUP.md §2; then live keys in production only. No real transaction has been made.

## I. Manufacturing report
- Calculations: integer tenths of a millimetre and paise throughout. Panel sizes, grooves, kerf and trim are covered by Rust unit and property tests (CABINET_RULES.md).
- Nesting: guillotine, multi-strategy, deterministic. Higher levels never use more sheets than lower ones (tested). The level is capped by plan on the server and mirrored in the browser.
- Exports: the CSV cut list and BOM and the PDF manufacturing pack are tested. DXF is checked for units, layers and closed outlines, and parsed independently with `dxf-parser`, with every CUT outline matched against the engine's placements.
- Limits: there is no drilling or groove geometry in the DXF, and it has not been imported into CAM software or cut on a machine. Panelura makes no CNC compatibility claim; the UI and docs say to run a test cut.

## J. Security report
Checks performed:
- Tenant isolation through Postgres RLS (tenancy tests, including a cross-tenant checkout verify returning 404).
- Server-side plans, prices, roles and payment state; the client is never trusted for these.
- Webhook signatures for Razorpay and Svix, plus replay and duplicate handling.
- Atomic tokens. Argon2id passwords. CSRF header. Per-IP rate limits.
- Log redaction of cookies and authorization headers; no tokens or links in logs.
- Secret-free frontend bundle. Startup refusal of mock providers and mismatched key modes.
- CSP and HSTS. Admin endpoints hidden behind a 404. Suspension. Dependency audit is clean.

Remaining risks:
- No external penetration test.
- No WAF or bot protection beyond rate limits.
- No 2FA for operators. Mitigation: grant operator access sparingly; adding TOTP is recommended.
- No error tracking.
- Backups not yet configured.

## K. Deployment report
- Hosting: none exists. The single-host compose layout is described in DEPLOYMENT.md and has not been run end to end.
- Domain and HTTPS: none yet. Caddy issues certificates automatically once DNS points at the host.
- Database: production instance not provisioned. Migrations are forward-only, and there is no drift against the dev database.
- Backups: scripts exist and the local drill passed; no production backups exist.
- Monitoring: none.

## L. Remaining blockers
External accounts and approvals (owner action):
1. Domain and DNS.
2. A hosting VM or PaaS.
3. Managed Postgres 17 with backups and point-in-time recovery.
4. An R2/S3 bucket and scoped key.
5. A Resend account, a verified domain with SPF/DKIM/DMARC, an API key and a webhook secret.
6. A Razorpay account: KYC and activation, test keys, four test plans and a webhook. Later, live keys, live plans and a live webhook.
7. Uptime monitoring and log or error tracking.

Business and legal:
8. Terms of service, privacy policy, refund/cancellation policy and a contact page.
9. A GST decision (inclusive pricing assumed) and the invoice format.

Verification still to do (needs the above):
10. Staging deploy.
11. A restore drill on the real database.
12. Razorpay test-mode scenarios and the `E2E_RAZORPAY_TEST` run.
13. Real inbox delivery.
14. Playwright against staging.
15. One authorised live subscription.

Unresolved product gaps (do not block a limited launch, but must not be advertised): KNOWN_ISSUES #6–#11.

## M. Final launch decision

**NOT READY FOR PRODUCTION.**

Evidence:
- The code passes every automated gate available locally (section D).
- Two critical gates are incomplete: real payments (Razorpay never exercised outside a fake) and real email delivery (no provider).
- The infrastructure gates are also incomplete: no hosting, HTTPS, production database, backups or monitoring.

Once the external items in L.1–L.9 are configured and the verification items in L.10–L.15 pass on staging, the expected status is GO-LIVE READY, with no further code changes anticipated beyond fixes those runs uncover.


## Addendum — 2026-12-17 (weeks 1–6 work, engine 0.4.0)
Built and verified locally: wardrobes (partitions, hanging rail), drawers (fronts, boxes, runners), wall/tall/drawer
presets, hardware counts and costs (hinges by door height with cup positions), multi-cabinet projects nested together,
automatic split of oversize backs, WhatsApp share, legal page drafts, staging env templates, `scripts/deploy.sh` with a
pre-migration backup, Cloudflare Tunnel option, `PLAYWRIGHT_BASE_URL` and a staging E2E workflow. Fixed: CI could never
pass (`pnpm -r test` failed on the test-less contracts package) and did not run on `development`; Caddy did not proxy
`/readyz`, which would have hidden API outages from uptime checks.

Checks after the final change: Rust fmt, clippy, 63 tests; WASM build; typecheck; contracts 7, API 132, web 27 tests;
web build; `pnpm audit` clean; Playwright 2 passed, 1 skipped (Razorpay, needs test keys); browser check of the editor,
3D, BOM, legal pages and share.

**Decision unchanged: NOT READY FOR PRODUCTION.** Blockers 1–5 in KNOWN_ISSUES still stand: real Razorpay test-mode
run, real email, hosting/backups, monitoring, and legal details/review/GST. They need the owner's accounts and a server.
