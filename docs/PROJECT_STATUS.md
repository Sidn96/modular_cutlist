# Project status — Panelura

_As of 2026-12-17, version 0.3.0. Status values: COMPLETE_AND_VERIFIED, IMPLEMENTED_BUT_UNVERIFIED, PARTIALLY_IMPLEMENTED, BROKEN, NOT_IMPLEMENTED, BLOCKED_BY_EXTERNAL_ACCESS._

"Verified" means checked by automated tests and/or a local browser run on this machine. It never means verified against a real third-party account.

| Module | Status | Evidence |
|---|---|---|
| Cabinet engine (base cabinet, panels, BOM, cost) | COMPLETE_AND_VERIFIED | 52 Rust tests incl. property tests; clippy clean |
| Nesting (basic / optimized / advanced levels) | COMPLETE_AND_VERIFIED | `dxf_and_levels.rs`; level cap tested in API |
| DXF export | COMPLETE_AND_VERIFIED (format) / not machine-verified | engine tests + independent `dxf-parser` check |
| CSV / PDF exports | COMPLETE_AND_VERIFIED | API tests; E2E downloads |
| Auth (register, sign-in, sessions, reset, change password) | COMPLETE_AND_VERIFIED | `auth`, `email` tests |
| Email verification with truthful states | COMPLETE_AND_VERIFIED (dev/memory drivers) | `email.test.ts`, VerifyBanner tests, browser check |
| Resend delivery + webhooks | IMPLEMENTED_BUT_UNVERIFIED | unit tests with fake fetch and Svix signatures; no real account |
| Plans & entitlements (5 tiers) | COMPLETE_AND_VERIFIED | `entitlements.test.ts` (28), pricing table checked in browser |
| Razorpay subscriptions & lifecycle | IMPLEMENTED_BUT_UNVERIFIED | `billing.test.ts` (22) against a contract fake; BLOCKED_BY_EXTERNAL_ACCESS for real test mode |
| Invoices (records with GST split) | PARTIALLY_IMPLEMENTED | no PDF tax invoice, no refunds |
| Multi-tenancy (RLS) | COMPLETE_AND_VERIFIED | `tenancy.test.ts` |
| Team & invites | COMPLETE_AND_VERIFIED | `org` tests; member limits per plan |
| Inventory (tiered) | COMPLETE_AND_VERIFIED | `inventory.test.ts` |
| Admin console (API + UI) | COMPLETE_AND_VERIFIED (local) | `admin.test.ts`; browser check |
| Panelura design system / frontend | COMPLETE_AND_VERIFIED (local, Chrome) | typecheck, build, 19 web tests, screenshots |
| E2E (Playwright) | PARTIALLY_IMPLEMENTED | 2 pass in Chrome; Razorpay flow skipped (needs keys) |
| Backup & restore | PARTIALLY_IMPLEMENTED | local drill passed; no production backups |
| Deployment / hosting / monitoring | BLOCKED_BY_EXTERNAL_ACCESS | no host, domain or accounts |
| Hardware, drawers, wall/tall units, wardrobes, rooms | NOT_IMPLEMENTED | roadmap |
