# System Design — Modular Cut-List Planner SaaS

Status: draft v1 · 2026-12-16 · builds on the proof of concept in `src/engine/`.

## 1. What the system must do well

| Priority | Quality | What it means in practice |
|---|---|---|
| 1 | **Manufacturing accuracy** | Cut sizes are exact; impossible designs are rejected, never "fixed" silently. |
| 2 | **Determinism** | Same inputs + same engine version → byte-identical panels, layouts, exports. |
| 3 | **Tenant isolation** | One workshop can never see or change another's data. |
| 4 | **Low running cost** | Heavy maths runs in the customer's browser; one small server to start. |
| 5 | **Responsiveness** | Editing a cabinet updates 3D, cut list and nesting in well under a second. |

**Not goals for v1:** real-time multi-user editing, mobile phone editing, native apps, AI features, microservices.

## 2. Big picture

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>configurator · 3D · sheets]
    W[Web Worker<br/>Rust engine as WASM]
    UI <-- postMessage --> W
  end

  subgraph Cloudflare
    CDN[Pages / CDN<br/>static SPA + WASM]
    R2[(R2 object storage<br/>exports, uploads)]
  end

  subgraph VM["App server (Docker)"]
    API[API · Fastify<br/>modular monolith]
    JOB[Job worker<br/>same codebase]
    ENG[Rust engine<br/>WASM in Node]
    API --- ENG
    JOB --- ENG
  end

  PG[(PostgreSQL<br/>data + job queue + sessions)]
  RZP[Razorpay<br/>subscriptions]
  MAIL[Email provider]

  UI -- HTTPS JSON --> API
  CDN -. serves .-> UI
  API --> PG
  JOB --> PG
  JOB --> R2
  UI -- signed URL --> R2
  RZP -- webhooks --> API
  API --> MAIL
```

**One codebase, two processes** on the server: `api` (HTTP) and `worker` (background jobs). They share modules and the database. No Redis: PostgreSQL also holds the job queue (pg-boss) and sessions, so there is one stateful service to back up.

## 3. The central idea: one engine, run in two places

The Rust geometry engine is the product. It compiles to WASM and runs:

| Where | Why | Trust |
|---|---|---|
| **Browser (Web Worker)** | Instant feedback while editing; costs you nothing. | Untrusted: only for display. |
| **Server (WASM inside Node)** | Recomputes from saved inputs for anything paid for or produced: PDF, DXF, production runs, inventory. | Authoritative. |

Because it is the *same compiled code*, browser and server always agree. This also closes the gap from the review: paid exports (DXF) are built on the server, so plan limits can't be bypassed in the browser.

```mermaid
sequenceDiagram
  participant U as User
  participant UI as React UI
  participant W as Worker (engine)
  participant API
  participant J as Job worker (engine)
  U->>UI: change width 600 → 650
  UI->>W: compute {gen: 42, inputs}
  W-->>UI: panels + boxes + layouts (gen 42)
  Note over UI: drops any result with gen < 42
  UI->>API: PUT /projects/:id/draft (If-Match: rev 7), debounced autosave
  API-->>UI: 200 rev 8
  U->>UI: Export DXF
  UI->>API: POST /exports {revision 8, format dxf}
  API->>API: check entitlement "dxf_export"
  API->>J: enqueue job
  J->>J: recompute from saved inputs, validate, render
  J->>R2: upload file
  UI->>API: poll / SSE status
  API-->>UI: signed URL (5 min)
```

## 4. Geometry engine (Rust)

```
crates/
  engine-core/     units (i64, 0.1 mm), ids, errors, versioned contract types (serde)
  construction/    rule sets: back types, joinery, overlays, clearances
  cabinets/        parametric modules → panels + assembly boxes
  hardware/        hinges, slides, shelf pins → quantities + drill points
  nesting/         guillotine (multi-strategy), MaxRects, validator, cut sequence, offcuts
  exports-dxf/     DXF writer + geometry validator (closed contours, layers, units)
  engine-wasm/     wasm-bindgen facade: compute(json) -> json, built for web and node
```

Rules carried over from the POC:

- **Integer lengths** (`i64`, tenths of a mm) everywhere; money uses integer paise. No floats in any manufacturing result.
- **No hidden non-determinism:** ordered maps only (`BTreeMap`), fixed strategy order, seeded randomness if any heuristic ever needs it.
- **Explicit errors:** `Result<Output, Vec<EngineError>>` with a field path and a message for each error. The engine never clamps or "fixes" input.
- **Versioned contract:** `{ contractVersion, engineVersion, inputs }` in, `{ engineVersion, inputHash, outputs }` out. TypeScript types and Zod schemas are generated from the Rust types (`schemars` → JSON Schema → Zod), so the contract can't drift.
- **Independent validators:** nesting and DXF output are re-checked by separate code paths (as `validateLayout` does in the POC).
- **Construction rule sets are data, not code:** e.g. "Workshop A: 18 mm ply, grooved 8 mm back, 1 mm band deducted". They're stored per organisation, versioned, and passed to the engine as inputs.

**Worker protocol:** each request carries a generation number and the UI ignores older results. Long nesting runs are cancelled by terminating the worker and starting a fresh one (WASM can't be interrupted mid-call). Cabinet maths runs on every keystroke; nesting is debounced (~300 ms).

**Tests:** hand-checked fixtures from real workshops, property tests (`proptest`) for nesting and validators, golden-file tests for DXF/PDF, and the same fixture suite run against both the WASM build and the native build.

## 5. Data model

### 5.1 Two kinds of project data

| Kind | Changes | Storage | Why |
|---|---|---|---|
| **Design inputs** (rooms, cabinets, chosen rules) | Constantly while editing | One versioned **JSONB document per revision** | A parametric design is naturally a document. Saving it whole makes revisions, restore and duplicate trivial. |
| **Production data** (panels, sheets, offcuts used, exports) | Frozen once "released to production" | **Normalised tables** | Needs querying, inventory links, reporting, and must never change after cutting starts. |

Derived results (panels, layouts) are **not stored for drafts**: they are recomputed from inputs + engine version (cheap, deterministic). They are stored only when a revision is released as a **Production Run**. This is the honest answer to "don't put everything in one JSON blob": the design document is JSON, the manufacturing record is relational.

### 5.2 Entities

```mermaid
erDiagram
  ORGANIZATION ||--o{ MEMBERSHIP : has
  USER ||--o{ MEMBERSHIP : has
  ORGANIZATION ||--o{ PROJECT : owns
  ORGANIZATION ||--o{ MATERIAL : catalog
  ORGANIZATION ||--o{ HARDWARE_ITEM : catalog
  ORGANIZATION ||--o{ RULE_SET : defines
  ORGANIZATION ||--|| SUBSCRIPTION : has
  PROJECT ||--o{ PROJECT_REVISION : history
  PROJECT_REVISION ||--o| PRODUCTION_RUN : released_as
  PRODUCTION_RUN ||--o{ PANEL : contains
  PRODUCTION_RUN ||--o{ SHEET_LAYOUT : contains
  SHEET_LAYOUT ||--o{ PLACEMENT : contains
  PANEL ||--o{ PLACEMENT : placed_as
  PRODUCTION_RUN ||--o{ EXPORT : produces
  MATERIAL ||--o{ STOCK_ITEM : stocked_as
  STOCK_ITEM ||--o{ INVENTORY_TXN : ledger
  OFFCUT ||--o| OFFCUT_RESERVATION : reserved_by
  PRODUCTION_RUN ||--o{ OFFCUT_RESERVATION : uses
  SUBSCRIPTION ||--o{ INVOICE : bills
  ORGANIZATION ||--o{ AUDIT_LOG : records
```

Key columns and constraints:

- Every tenant table has `org_id NOT NULL` and a composite index starting with `org_id`.
- `project`: `current_revision INT` for optimistic concurrency (`If-Match`), `archived_at`, `deleted_at` (soft delete, purged after 30 days).
- `project_revision`: `(project_id, number)` unique; `inputs JSONB`, `contract_version`, `engine_version`, `input_hash`, `created_by`, `kind` (`autosave` | `named`). Autosaves are squashed: only the latest autosave since the last named revision is kept, so the table doesn't grow without limit.
- `production_run`: immutable after insert (no UPDATE grant on its rows except `status`); stores `engine_version` and `input_hash`.
- `inventory_txn`: append-only ledger (`+receive`, `-consume`, `±adjust`); stock level = sum of the ledger (with a cached balance column updated in the same transaction).
- `offcut_reservation`: `UNIQUE(offcut_id)`, so two projects physically cannot reserve the same offcut. It's created inside a transaction with `SELECT … FOR UPDATE` on the offcut.
- `invoice`: `UNIQUE(financial_year, sequence)` for gap-free GST invoice numbers (you are the single seller).
- **Organization vs Workspace:** v1 has Organization only. Add Workspace later if one workshop genuinely needs separate spaces.

### 5.3 Tenant isolation, twice

1. **Application:** every repository function requires `orgId` from the authenticated session; there is no query helper without it.
2. **Database:** PostgreSQL Row-Level Security on every tenant table, using `current_setting('app.org_id')`, set per transaction by the API. A bug in layer 1 still returns zero rows instead of another tenant's data.
3. **Tests:** an automated suite creates two orgs and tries every endpoint across the boundary.

## 6. Backend

**Stack:** Node LTS, TypeScript, Fastify, Prisma (plus raw SQL for RLS policies and locking queries), Zod schemas → OpenAPI via `fastify-type-provider-zod`.

**Modules** (folders in one app, each with routes / service / repository):
`identity` (auth, users, orgs, members, invites) · `catalog` (materials, edge bands, hardware, rule sets) · `projects` (projects, revisions, sharing) · `manufacturing` (production runs, exports) · `inventory` · `billing` (plans, subscriptions, entitlements, invoices, webhooks) · `audit`.
A module only calls another through its exported service, never its tables.

**Main endpoints (`/v1`):**

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register · /login · /logout · /verify-email · /password-reset` |
| Orgs | `GET/PATCH /org`, `GET/POST/DELETE /org/members`, `POST /org/invites` |
| Catalog | CRUD `/materials`, `/edge-bands`, `/hardware`, `/rule-sets` |
| Projects | CRUD `/projects`, `PUT /projects/:id/draft` (If-Match), `GET/POST /projects/:id/revisions`, `POST /projects/:id/restore/:rev`, `POST /projects/:id/duplicate`, `POST /projects/:id/share-links` |
| Manufacturing | `POST /projects/:id/release` → production run, `POST /runs/:id/exports`, `GET /exports/:id` (status + signed URL) |
| Inventory | `GET/POST /stock`, `POST /stock/:id/transactions`, `GET /offcuts`, `POST /runs/:id/reserve-offcuts` |
| Billing | `GET /billing`, `POST /billing/checkout`, `POST /billing/cancel`, `POST /webhooks/razorpay` |

**Authentication:** server-side sessions in PostgreSQL, sent as an `HttpOnly; Secure; SameSite=Lax` cookie; passwords hashed with argon2id; CSRF token on state-changing requests; rate limits on auth routes. Sessions beat JWTs here: instant logout and revocation, and nothing secret is kept in the browser.

**Roles:** `owner` (billing, delete org) · `admin` (members, catalog) · `designer` (projects) · `workshop` (view runs, record inventory, download exports) · read-only share links (signed token, project-scoped, expirable).

**Background jobs (pg-boss on PostgreSQL):** PDF/DXF exports, emails, webhook retries, nightly purge of soft-deleted rows, autosave squashing. Each job is idempotent and keyed by `(type, entity_id, input_hash)`.

## 7. Plans and entitlements

- `plan` → list of entitlements (`dxf_export`, `inventory`, `max_projects=5`, `max_members=1`, `advanced_nesting`…), stored as data.
- One API guard: `requireEntitlement('dxf_export')` and `checkQuota('projects')`. The frontend reads the same list only to hide buttons; the backend is the only enforcer.
- **Razorpay Subscriptions** as the first provider, behind a `PaymentProvider` interface (`createSubscription`, `cancel`, `parseWebhook`). Stripe can be added behind it later.
- Webhooks: verify the HMAC signature → insert the event ID into `webhook_event` (unique) → process in a transaction → update the subscription and entitlements. Replays are no-ops.
- Lifecycle: `trialing → active → past_due (7-day grace) → halted → cancelled`. On downgrade, data is kept read-only and nothing is deleted.
- **GST invoices:** seller GSTIN, buyer GSTIN (optional), the right SAC code for SaaS (confirm with your CA), CGST+SGST or IGST by state, gap-free numbering per financial year, and a PDF generated by the job worker.

## 8. Exports

| Format | Built where | Notes |
|---|---|---|
| CSV (cut list, BOM) | Browser for drafts, server for runs | Plain data, cheap. |
| PDF (sheets, labels, BOM, assembly) | Server job (Node + `pdfkit`), layout data from the engine | Deterministic: fixed fonts embedded, no timestamps in content. |
| DXF | Server job, Rust `exports-dxf` crate | Layers `CUT`, `DADO`, `RABBET`, `DRILL`, `POCKET`, `ENGRAVE`; validated before upload. Machine profiles (units, origin corner, tool conventions) are data; a profile is marked "verified" only after a real machine test. |

Files go to R2 under `org/{orgId}/runs/{runId}/…` and are downloaded via short-lived signed URLs issued after a permission check. The same `(run, format, engine version)` is never rendered twice.

## 9. Frontend

- React 19 + Vite + TypeScript (strict), React Router, Zustand, React Hook Form + Zod (generated schemas), Tailwind, React Three Fiber + Drei, Vitest, Playwright.
- **State:** a project store holding the design document, with undo/redo as a stack of immutable snapshots (designs are small; patches aren't worth the complexity yet). A separate derived-results store fed only by the worker.
- **Autosave:** debounced 2 s after edits, using `If-Match`. A 409 shows "changed elsewhere — reload or overwrite" and never silently overwrites.
- **Feature folders:** `features/{auth,projects,configurator,viewport,nesting,cutlist,bom,exports,catalog,inventory,billing,settings}`. No parallel `components/{domain}` tree.
- 3D: instanced meshes for repeated panels and geometry cached by panel hash. The room editor is a later milestone (see §13).

## 10. Deployment and operations

```mermaid
flowchart TB
  DNS[Cloudflare DNS + proxy + WAF]
  DNS --> PAGES[Cloudflare Pages<br/>app.example.in]
  DNS --> TUN[Cloudflare Tunnel]
  TUN --> CADDY[VM: reverse proxy]
  CADDY --> API2[api container]
  WK[worker container]
  API2 & WK --> DB[(Managed PostgreSQL<br/>Mumbai region, PITR)]
  WK --> R2b[(R2)]
  DB -. nightly pg_dump .-> R2b
```

- **Environments:** `dev` (Docker Compose locally: Postgres, MinIO, API, worker, Vite), `staging` (small VM with its own database, deployed automatically from `main`), `prod` (deployed by manually promoting the same image tag after staging smoke tests).
- **Hosting:** one small VM in an Indian region (2 vCPU / 4 GB is plenty to start), managed PostgreSQL in the same region, R2 for files (no egress fees), and Cloudflare Tunnel so the VM has no open inbound ports (the same setup you already use for konkaniva).
- **CI (GitHub Actions):** lint → type-check → Rust tests → WASM build → Vitest → API integration tests against a real Postgres → Playwright against Compose → build images → deploy to staging.
- **Migrations:** expand/contract only (add, backfill, then remove in a later release); run as a one-off container before the new API starts; any destructive step needs a verified backup from the last hour.
- **Backups:** managed PITR (7+ days) plus a nightly encrypted `pg_dump` to R2 kept for 30 days. A monthly automated restore into a scratch database runs the smoke tests.
- **Observability:** structured JSON logs (pino) with request ID and org ID, Sentry for frontend and backend errors, `/healthz` and `/readyz`, an external uptime check, and alerts on job failures and webhook errors.
- **Rough cost at launch** (my estimate; check current prices): VM ₹1,500–3,000, managed Postgres ₹1,500–4,000, Cloudflare and R2 ₹0–500, email ₹0–1,000. Around **₹3–9k per month** until real usage grows.

## 11. Security checklist (design level)

Argon2id hashing · session cookies with CSRF protection · RLS + app-level org scoping · Zod on every input and size limits on JSON bodies · CORS limited to the app origin · strict CSP (no inline script; WASM allowed via `wasm-unsafe-eval`) · rate limits per IP and per org · HMAC-verified webhooks with replay protection · signed short-lived file URLs · secrets only in the server environment (nothing secret in the SPA) · audit log for membership, billing, release and inventory changes · `npm audit` / `cargo audit` in CI as a release gate.

## 12. Performance targets (to be measured, not assumed)

| Operation | Target |
|---|---|
| Single cabinet decomposition (WASM) | < 5 ms |
| Nesting 200 parts, 30 strategies | < 500 ms in a worker |
| Kitchen project (30 cabinets) full recompute | < 1 s |
| 3D viewport, 30 cabinets | 60 fps on a mid-range laptop |
| API p95 (CRUD) | < 150 ms |
| DXF/PDF export job | < 10 s |

**What breaks first as usage grows:** server-side export jobs → add worker replicas (stateless). Next, Postgres connections → add PgBouncer. Read-heavy reporting → add a read replica. None of these need new architecture.

## 13. Build order

| Milestone | Delivers | Proves |
|---|---|---|
| **M1 Engine** | Rust port of the POC engine with the same tests; WASM for web and node | Accuracy + determinism |
| **M2 Configurator** | Multiple cabinet types, rule sets, drawers, hardware positions | Real workshop fit |
| **M3 Save + accounts** | Auth, orgs, projects, revisions, autosave, RLS | Can be used daily |
| **M4 Production** | Release runs, server PDF + CSV, labels | First paid value |
| **M5 Billing** | Razorpay, plans, entitlements, GST invoices | Revenue |
| **M6 DXF + machine profiles** | Validated DXF, one CNC verified with a real customer | Pro tier |
| **M7 Inventory + offcuts** | Stock ledger, offcut reuse across projects | Workshop tier |
| **M8 Room editor** | Walls, placement, snapping, multi-cabinet layouts | Designer appeal |

## 14. Key decisions

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Where calculations run | Same Rust/WASM in browser and server | Browser only; server only | Instant UI and enforceable paid features. |
| Job queue | pg-boss on Postgres | BullMQ + Redis | One less service to run and back up; volume is low. |
| Auth tokens | Server sessions + cookie | JWT in localStorage | Revocable, nothing exposed to XSS. |
| Tenant isolation | App scoping + Postgres RLS | App scoping only | Defence in depth for the worst kind of bug. |
| Draft storage | JSONB document per revision | Fully normalised drafts | Simple revisions and restore; production data is still relational. |
| Payments | Razorpay first, behind an interface | Stripe first | Stripe is hard to get for new Indian accounts; Razorpay supports UPI. |
| Files | Cloudflare R2 | S3 | No egress fees; already on Cloudflare. |
| Architecture | Modular monolith, 2 processes | Microservices | Small team; clear module boundaries are enough. |

## 15. Open questions (need your input)

1. **Reference cabinets:** 3–5 real cabinets with a workshop's actual cut lists, to become the test fixtures.
2. **Construction conventions** of your first customers: board types, laminate thickness, banding rules, hinge/slide brands.
3. **CNC machines** used by target customers, so the first DXF profile can be tested on real hardware.
4. **Business details:** GST registration and state, company name for invoices, domain name.
5. **Hosting provider choice** in an Indian region and the managed Postgres provider.
