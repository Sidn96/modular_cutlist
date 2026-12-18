# Release readiness — 2026-12-18

Scope: engine 0.5.0 → **0.5.1** (nesting `guillotine-multistrategy-0.4.0`), branch `development` at `449556f` plus the fixes below (uncommitted at time of writing).

## Verdict: **CONDITIONAL GO**

No open P0 or P1. Four P1s and one P2 were found and fixed, each with a regression test. Before release:

1. Commit and deploy the fixes. Deploy must run `prisma migrate deploy` (it does: `scripts/deploy.sh`), because `20261218000100_field_encryption` is required. Without it, registration returns 500.
2. Run one real Razorpay **test-mode** checkout (`e2e/core-flow.spec.ts` › "Razorpay test mode"). It was skipped here: no test keys. Billing logic is covered by 22 API tests against a fake provider, but not against the real API.
3. Unchanged from `PROJECT_STATUS.md`: reference fixtures are not yet validated against a physical build.

## Evidence (final run)

| Suite | Result |
|---|---|
| Rust (`cargo test --workspace`, 9 binaries) + clippy | all pass, 0 warnings |
| New property suite `crates/engine/tests/invariants.rs` | 7 pass; 400 random nesting jobs + 6000 random cabinets + BOM reconciliation per run; repeated on 5 extra random seeds |
| API (Vitest, real PostgreSQL, fresh migrated DB) | **153/153** (151 existing + 2 new) |
| Contracts / Web unit | 8/8 · 41/41 |
| Typecheck (all packages) | clean |
| Playwright, local Chrome | **8 passed**, 1 skipped (Razorpay test mode) |

The new oracle checks: no overlap closer than kerf; parts inside the sheet minus trim (offcut sheets edge to edge); grain parts never rotated; placed size equals cut size; every part placed exactly `qty` times (matched by panel id, not by key); utilization finite and in [0, 1]; reported offcuts inside the sheet, clear of parts, **and not crossed by any cut**; BOM sheet count = layouts, BOM part area = drawn area, edge banding = Σ banded edges; deterministic; any input within field limits is either planned or refused with field errors (never a panic, NaN or zero-size part).

**Stress (native release build, 2 materials, mixed grain):**

| Parts | Basic | Standard | Advanced |
|---|---|---|---|
| 500 | 4 ms | 25 ms | 126 ms |
| 1,000 | 17 ms | 95 ms | 461 ms |
| 2,000 | 62 ms | 369 ms | 1,770 ms |

All layouts pass the oracle. In the browser, the largest allowed project (50 cabinets, 337 cut-list rows, 63 sheets) took ~5 ms per solve on Free (Basic level). Over 20 rapid edits: 2 main-thread long tasks (max 102 ms), heap 49 → 52 MB, sheet tab renders in 15 ms.

## Defects

### P1-1 Short doors printed reversed hinge positions — FIXED
- **Repro:** a doors-only cabinet 300 × 300 × 300 mm, 150 mm toe kick, 1 door → plan → cut list › Door machining.
- **Expected:** refused (door below 200 mm minimum). **Actual:** 147 mm door, "Hinge cups … at 100 / 47.1 mm from the bottom". The second cup is drilled 53 mm below the first.
- **Root cause:** `MIN_DOOR_HEIGHT_MM` was only enforced when the cabinet had drawers. `hinge_positions` then got a negative span; `div_round`'s `debug_assert` fired in debug builds and the error passed silently in release.
- **Fix:** `cabinet.rs` validates door height for doors-only cabinets (`heightMm` error); `hinge_positions` clamps its inputs.
- **Test:** `short_doors_are_refused_not_mis_drilled`.

### P1-2 Hinge cups coincide or overlap on doors of 200–235 mm — FIXED
- **Repro:** 660 × 370 × 168 mm, 160 mm toe kick, 10 mm gap, 1 door (found by fuzzing) → a 200 mm door.
- **Expected:** two separate 35 mm cups. **Actual:** "at 100 / 100 mm": both cups in the same hole.
- **Root cause:** the fixed 100 mm end offset is half the minimum door height, so the spacing between cups is 0.
- **Fix:** on short doors the end offset shrinks to keep cups ≥ 100 mm apart, and never under 50 mm from the door end.
- **Test:** `any_in_range_cabinet_plans_or_is_refused` asserts cups ≥ 35 mm apart and ≥ 17.5 mm from the edges.

### P1-3 Reported reusable offcuts were sliced by the cut sequence — FIXED
- **Repro:** default base cabinet → PDF export → Sheet 1. Cut 6 runs edge to edge through "offcut 409 × 677". Found on almost every sheet that has an offcut.
- **Expected:** offcuts listed on the PDF and sent to offcut stock exist in one piece after following the cut order. **Actual:** the saw splits them in two, so inventory records pieces that don't exist and later jobs can plan on them.
- **Root cause:** offcuts come from the packer's free rectangles, but `validate_layout`'s cut sequencer didn't know they existed and took the first valid rip.
- **Fix (`nesting.rs`):** the sequencer prefers cuts that keep offcuts whole. Failing that, it makes a "release" cut that sets an offcut aside; only as a last resort does it accept a crossing cut, and `offcuts_after_cuts` then reports the real pieces (dropping any below the minimum size). The sample sheet now keeps 409 × 677 whole (7 cuts).
- **Test:** the oracle check "not crossed by any cut" across all property suites.

### P1-4 Monthly export / DXF limit bypassable with parallel requests — FIXED
- **Repro:** Starter workspace with 19 of 20 DXF used; 8 parallel `POST /v1/projects/:id/exports {format:"layout.dxf"}`.
- **Expected:** one 201, seven 402. **Actual:** two 201, ending at 21/20. More parallelism means more overage.
- **Root cause:** the advisory lock and count ran in one transaction; the insert ran in a second one after the file was built.
- **Fix:** keep the early count (refuses fast without building the file), then lock, re-count and insert in the same transaction.
- **Test:** `entitlements.test.ts` › "gives the last DXF slot to exactly one of many parallel requests".

### P2-1 CSV formula injection — FIXED
- **Repro:** set a material name to `=HYPERLINK("http://evil.example","open")` → export `cutlist.csv` or `bom.csv` → open in Excel.
- **Expected:** shown as text. **Actual:** a live formula.
- **Root cause:** `csv.rs` `cell()` handled quoting only.
- **Fix:** OWASP rule: prefix `'` to cells starting with `= + - @`, tab or CR, unless the cell is a plain number.
- **Tests:** `csv::tests::neutralises_formulas_but_keeps_numbers`, `exports.test.ts` › "neutralises spreadsheet formulas in user-typed names".

### P3-1 Colliding part keys silently dropped a part when filling stock offcuts — FIXED (latent)
Two panels with the same id (or `A` qty 2 next to a panel `A-1`): `best_fill` tracked parts by key, and one part vanished from the plan. The cabinet builder generates unique ids, so the UI can't trigger this today. `nest_panels` now refuses duplicate keys. Test: `colliding_part_keys_are_refused_not_dropped`.

### P3-2 Tabs not operable as tabs for assistive tech — FIXED
Editor and admin tab bars had `role="tab"` but no arrow/Home/End keys, roving tabindex, `aria-controls` or `tabpanel`. A new shared `TabList` + `tabPanelProps` in `components/common/ui.tsx` follows the WAI-ARIA tabs pattern. Test: `e2e/resilience.spec.ts` › keyboard.

### Open (P3, not blocking)
- **Contrast:** `--color-accent` as text is 3.95:1 on elevated and 4.31:1 on surface backgrounds; white on the primary button is 4.11:1 (AA needs 4.5). All other tokens pass (muted 6.7–8.0, danger 5.6–6.6). Brand decision.
- **No cancellation of an in-flight solve:** the worker coalesces latest-wins, but a running solve isn't cancelled. Worst case is about 2× solve time (~2–4 s at 2,000 parts on Advanced in WASM). Option: `terminate()` and respawn the worker on new input when busy longer than ~300 ms.
- **PDF 6 pt text** for offcut labels and cut numbers: readable in the rendered PDF, but small for a shop floor. Consider 7–8 pt.
- **Encrypted payload replay:** an identical sealed request can be replayed to the same endpoint within the 5-minute skew window. Still needs the session cookie and TLS. Option: a short-lived `(kid, iv)` cache.
- **Startup does not detect pending migrations:** a server on an un-migrated DB returns 500 on register instead of refusing to start. Consider a startup check of `_prisma_migrations` against the bundled migrations.

## Not applicable / not covered
- **Guest (unauthenticated) editor and watermarked preview:** the app has none. `/app` requires login; Free is the entry tier and gets exports refused with 402 (covered).
- **Inch/fraction units and XLSX export:** not features. mm-only units (Rust `mm()` rounds half away from zero with a nudge; TS mirrors use `Math.round` on DB-sourced 2-dp values, consistent in practice).
- **DXF validity:** covered by the existing independent `dxf-parser` test (mm units, closed outlines inside sheets).
- **Offline:** the service worker caches the app shell (network-first pages, cache-first hashed assets, `/v1` never cached), so `/measure` works offline.
- **Cross-browser:** only Chrome was run (the Playwright project is Chrome-only). Firefox and WebKit not covered.
- **Billing state machine:** checkout, signature verification, duplicate replay, out-of-order events, halted → recovered, cancel, expiry, upgrade now / downgrade at cycle end are covered by existing API tests (all pass). Real-provider run outstanding (see conditions).
