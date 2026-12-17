# 0004 — Tenant isolation in the application *and* in PostgreSQL

Status: accepted (2026-12-16)

## Decision
- Every tenant table has `org_id`; every request runs inside `withOrg(orgId)`, which opens a transaction and sets `app.org_id` with `set_config(..., true)` (transaction-local, safe with pooling).
- PostgreSQL RLS (`ENABLE` + `FORCE`) restricts rows to `app_org()`. The API connects as `panelura_app`, which does not own the tables; migrations run as the owner role.
- A few flows legitimately cross tenants before a tenant is known (registration, login, invite acceptance, public share links, payment webhooks). They use `withSystem`, which sets `app.bypass_rls`. Each use is listed in `docs/security/SECURITY.md`.
- `audit_logs` and `inventory_txns` are append-only: UPDATE/DELETE revoked from the app role.

## Consequences
A missing `where orgId` in application code returns nothing instead of another workspace's data. Verified by `apps/api/test/tenancy.test.ts`.
