# Security model

## Authentication
- argon2id password hashes; login compares against a dummy hash when the email is unknown (timing).
- Server-side sessions: random 32-byte token in an `HttpOnly; SameSite=Lax; Secure (prod)` cookie `sid`; DB stores SHA-256 only. 30-day sliding expiry. Password reset deletes every session of the user. Removing a member deletes their sessions in that workspace.
- One-time tokens (email verification 24 h, password reset 1 h, invites 7 d) stored hashed, single use.
- Rate limits: 300 req/min/IP globally, 10/min on auth endpoints.

## CSRF
Unsafe `/v1` requests must carry `x-panelura-csrf: 1` (browsers cannot add custom headers cross-site without a CORS preflight, which only `APP_ORIGIN` passes). Webhooks are exempt and authenticated by HMAC instead.

## Authorisation
Roles: owner > admin > designer > workshop. Checked on the server per route (`requireRole`). Plan limits are enforced on the server (`entitlementsOf`, HTTP 402 `plan_limit`); the UI only mirrors them.

## Tenant isolation
See [ADR 0004](../decisions/0004-row-level-security.md). `withSystem` (RLS bypass) is used only in:
| Where | Why |
|---|---|
| `auth/routes.ts` register | creates the user and their first workspace |
| `auth/routes.ts` login | finds the user's first membership before a workspace is known |
| `auth/routes.ts` /me/workspaces | lists the user's own memberships across workspaces |
| `org/routes.ts` invite accept | the invite token identifies the workspace |
| `projects/routes.ts` GET /shared/:token | public share link, token hashed |
| `billing/routes.ts` webhook | Razorpay event identifies the workspace via subscription id |

## Secrets
Only in environment variables (`.env` is git-ignored; `.env.example` has no values). Production refuses to start with `log` email or `local` storage. No secret is shipped to the browser bundle — the web app has no environment secrets at all.

## Payments
Hosted checkout; no card data stored or transmitted through the API. Webhook signature verified with constant-time comparison; events deduplicated by id.

## Files
Local driver rejects paths that escape its root. Downloads require an authenticated member of the owning workspace; S3 downloads use 5-minute presigned URLs.

## Known gaps
- No 2FA, no account lockout beyond rate limiting.
- No virus scanning (no uploads exist yet).
- Dependency audit (`pnpm audit`) is run manually, not yet gated in CI.
- No external penetration test has been performed.
