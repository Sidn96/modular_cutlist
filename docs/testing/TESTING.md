# Testing

| Layer | Tool | Command | What it proves |
|---|---|---|---|
| Engine | `cargo test` + proptest | `pnpm test:rust` | Hand-calculated reference cabinet; nesting edge cases; validator catches overlap, kerf, bounds, grain, non-guillotine layouts; 64 random cases always valid; determinism; CSV byte output |
| API | Vitest against real PostgreSQL | `pnpm --filter @panelura/api test` | Auth flows, RLS isolation at SQL level, roles, plan limits, revision conflicts, exports byte-identical, billing webhook idempotency + GST, inventory concurrency |
| Web | Vitest + Testing Library (jsdom) | `pnpm --filter @panelura/web test` | Engine client coalescing, editor store (undo/redo/save races), forms |
| E2E | Playwright | `pnpm test:e2e` | Register → design → export in a real browser |

API tests need the test database: `pnpm db:up` then optionally override `TEST_DATABASE_URL_MIGRATE` / `TEST_DATABASE_URL` (defaults point at the compose database on port 5433) (see `apps/api/test/global-setup.ts`). The global setup resets the test database with all migrations before each run.

Reference fixtures are hand-calculated from the formulas in `docs/geometry/CABINET_RULES.md`. They are **not** validated against a physical build yet — see PROJECT_STATUS.md.
