# Production audit

Audit of the repository at the start of the production phase (when the product was called OXIRA) (version 0.2.x), and its state after this phase (0.3.0).
Status values as in PROJECT_STATUS.md.

## Baseline found at the start

| Module | Status at start | Finding |
|---|---|---|
| Engine (cabinet, BOM, cost, nesting) | COMPLETE_AND_VERIFIED | Solid, deterministic, well tested. One fixed nesting strategy set; no levels. |
| DXF | NOT_IMPLEMENTED | UI said "planned". |
| Plans | PARTIALLY_IMPLEMENTED | 4 tiers (no Basic). Paid prices matched, limits did not: Free had 3 projects and CSV, Starter 50 projects, no 3D gating, inventory Workshop-only, and Professional's `dxfExport: true` pointed at a feature that did not exist. Plan data duplicated between API and web. |
| Entitlement enforcement | PARTIALLY_IMPLEMENTED | Projects/exports gated by booleans; no nesting cap, no DXF quotas, no fair-use ceilings; member limit not rechecked when accepting an invite (race). |
| Razorpay | PARTIALLY_IMPLEMENTED | Create subscription + webhook; statuses incomplete (no authenticated/halted/paused/expired); no plan-amount check; no checkout record (late webhooks could attach to the wrong state); no upgrade/downgrade/cancel/recover flows; no ordering protection. |
| Email | BROKEN (truthfulness) | Register always showed "Please confirm your email address using the link we sent you." even with the dev `log` driver. No delivery tracking, no provider with events, plain-text templates. |
| Auth tokens | PARTIALLY_IMPLEMENTED | Token consumption not atomic (double use possible under concurrency); older links stayed valid after resend; no change-password; no resend cooldown. |
| Admin | NOT_IMPLEMENTED | No operator console, suspension or webhook reprocessing. |
| Environment safety | PARTIALLY_IMPLEMENTED | Production refused local storage and log email; did not distinguish staging, nor refuse live keys outside production. |
| Design | PARTIALLY_IMPLEMENTED | Light generic UI, "Cut-List Planner" name. |
| E2E | PARTIALLY_IMPLEMENTED | One spec, never run. |
| Backups | NOT_IMPLEMENTED | Documented intent only. |
| Deployment | BLOCKED_BY_EXTERNAL_ACCESS | Compose files, no host. |

## After this phase
See PROJECT_STATUS.md for the module table, KNOWN_ISSUES.md for open items and FINAL_PRODUCTION_REPORT.md for the decision.
