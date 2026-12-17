# Project status

Last updated: 2026-12-17 · Engine 0.2.0 · Contract v1

Every "verified" line below names the check that was actually run on this date. Nothing is deployed.

## Implemented and verified

| Area | Verification |
|---|---|
| Rust engine: cabinet → panels, guillotine nesting (30 deterministic strategies), independent layout validator with cut sequence, BOM in paise, CSV | `cargo test --workspace`: **46 passed, 0 failed** (incl. 64-case property test). `cargo clippy -D warnings` and `cargo fmt --check` clean. |
| WASM builds (browser + Node) | `pnpm wasm` succeeded; browser bundle 184 kB (80 kB gzip). |
| Web app: auth pages, projects, editor (worker engine, 3D, cut list, sheets, BOM, autosave with If-Match, undo/redo, history/restore, share, exports), materials, inventory, team, billing, profile, public shared view | `pnpm --filter @cutlist/web test`: **14 passed**. `tsc` clean. Production build succeeded. |
| End-to-end in a real browser against the real API + PostgreSQL 17 | Manual run on localhost: register → create project → 3D renders → width edit autosaves (rev 2) → cut list matches hand formulas (top 864, back 879 × 699, doors 447) → 9 shelves refused with message → server CSV export correct → PDF refused on Free with 402 → request without CSRF header 403 → PDF on Professional: 7 pages, 56 ms, visually inspected. |
| Tenant isolation over HTTP | Second workspace gets 404 on another workspace's project, revisions, exports list, share links, and export download; anonymous download 401. |
| API integration suite: auth, tenancy (incl. SQL-level RLS checks as the app role), projects and revision conflicts, export determinism, billing webhooks + GST, inventory concurrency, org/roles | `pnpm --filter @cutlist/api test` against PostgreSQL 17: **67 passed, 0 failed**, three consecutive runs (2026-12-17). |
| Migrations | `prisma migrate deploy` applied `init` + `rls` to an empty PostgreSQL 17 database; seed ran through the API as the non-owner `cutlist_app` role. |
| Dependency audit | `pnpm audit --prod --audit-level high`: no known vulnerabilities (two transitive Prisma CLI deps pinned via overrides). |
| OpenAPI | `pnpm --filter @cutlist/api openapi` generated `docs/api/openapi.json` (39 paths). |

## Written but not yet run

| Item | Why not run | How to run |
|---|---|---|
| Playwright core flow (`apps/web/e2e/core-flow.spec.ts`) | Needs `playwright install chromium` (a browser download). | `pnpm --filter @cutlist/web exec playwright install chromium && pnpm test:e2e` |
| CI workflow `.github/workflows/ci.yml` | No remote repository yet. | Push to GitHub. |
| Dockerfiles, Caddy config, `compose.prod.yml` | Docker on the dev machine could not start new containers. | `docker compose -f infrastructure/docker/compose.prod.yml build` |

## Implemented, not externally verified

- **Razorpay billing**: checkout, cancel, HMAC-verified idempotent webhooks, GST-inclusive invoices numbered per financial year. Tested only against a fake; **never run against a Razorpay account**. Billing endpoints return 503 until keys are set.
- **S3/R2 storage driver**: written against the AWS SDK; never run against a real bucket.
- **SMTP email driver**: never sent a real email. Development prints links to the console.

## Not implemented

- DXF / CNC export (no machine profile has been tested; nothing claims CNC compatibility).
- Hinge boring positions, drawers, corner units, multi-cabinet rooms.
- 2FA, account lockout, audit log viewer UI, inventory ledger view in the UI, offcut reservation from the editor.
- Background job queue (exports are synchronous — ADR 0005).
- Physical validation: reference cabinets are hand-calculated; **no cabinet has been cut and assembled from these outputs yet**.

## Fixed during verification (2026-12-16)
- `?archived=false` was parsed as `true` (`z.coerce.boolean`): archived projects would have shown in the active list. Now `z.stringbool()`.
- PDF download lacked the `.pdf` extension.
- PDF printed "¹" for ₹ (standard fonts lack the glyph): now "Rs.".
- Assembly guide told the user to fix the top before sliding in a grooved back. Reordered.
- Export and share-link listings returned an empty 200 for another workspace's project. They now return 404, and the tenancy tests cover them.

- Saving a named version left the previous autosave in history (the cleanup included the new named revision in its search). Caught by the API suite on 2026-12-17.

## Local environment notes
- The API test setup runs `prisma migrate reset` on the local `cutlist_test` database. Prisma requires explicit consent when an AI agent runs it; the user gave it on 2026-12-17.
- Docker Desktop on the development machine pulls images but hangs starting new containers. `scripts/db-native.sh start` runs PostgreSQL 17 (Homebrew) on the same port (5433) with the same roles as `docker-compose.yml`.
