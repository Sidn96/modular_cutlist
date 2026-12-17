# Panelura

_Design. Optimize. Manufacture._

Turns parametric cabinet designs into accurate cut lists, guillotine-cuttable sheet layouts, costed bills of materials and printable manufacturing packs and DXF layouts — for modular kitchen, wardrobe and furniture workshops (India first: INR, GST, Razorpay).

> Status: pre-release, **not ready for production** until external services are configured. See [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md), [docs/FINAL_PRODUCTION_REPORT.md](docs/FINAL_PRODUCTION_REPORT.md) and [docs/GO_LIVE_CHECKLIST.md](docs/GO_LIVE_CHECKLIST.md).

## Layout

| Path | What |
|---|---|
| `crates/engine` | Rust geometry engine: cabinet → panels → nesting → BOM → CSV. Integer tenths of a mm, deterministic. |
| `packages/engine-wasm` | WASM builds of the engine (`web/` for the browser worker, `node/` for the API). Generated: `pnpm wasm`. |
| `packages/contracts` | Shared TypeScript types, Zod schemas, presets. |
| `apps/api` | Fastify + Prisma + PostgreSQL (row-level security). Auth, workspaces, projects with revisions, exports (CSV/PDF/DXF), Razorpay subscriptions, transactional email, inventory, admin console. |
| `apps/web` | React + Vite. Editor runs the engine in a Web Worker; 3D preview with react-three-fiber. |
| `docs/` | [System design](docs/architecture/SYSTEM_DESIGN.md), [decisions](docs/decisions/README.md), [geometry rules](docs/geometry/CABINET_RULES.md), [nesting](docs/manufacturing/NESTING.md), [security](docs/security/SECURITY.md), [testing](docs/testing/TESTING.md), [deployment](docs/deployment/DEPLOYMENT.md), [OpenAPI](docs/api/openapi.json). |

## Requirements
Node 22+, pnpm 10, Rust stable with `wasm32-unknown-unknown`, wasm-pack, PostgreSQL 17 (Docker Compose provided).

## First run

```bash
pnpm install
```

```bash
pnpm wasm && pnpm --filter @panelura/contracts build
```

```bash
pnpm db:up
```

```bash
cp .env.example apps/api/.env && pnpm db:migrate && pnpm db:seed
```

```bash
pnpm dev
```

Web: http://localhost:5173 · API: http://localhost:4000 · API docs: http://localhost:4000/docs. In development, emails (verification, reset, invites) are printed to the API console. The seed prints a demo login once.

## Checks

```bash
pnpm test
```

Runs Rust tests then every package's Vitest suite (API tests need PostgreSQL). Also: `pnpm typecheck`, `pnpm --filter @panelura/web build`, `pnpm test:e2e`.
