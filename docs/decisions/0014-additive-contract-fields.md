# 0014 — Grow the engine contract additively; projects hold many cabinets

**Status:** accepted (engine 0.4.0).

## Context
Workshops need wardrobes, drawers, hardware and whole-kitchen projects. Designs saved under contract 1 must keep opening,
exporting and producing the same parts.

## Decision
- New cabinet fields (`partitionCount`, `hangingRail`, `drawerCount`, `drawerFrontHeightMm`, `drawerSideClearanceMm`,
  `hardware`) and `PlanInput.extraCabinets` are **optional with defaults** in the Rust serde types, the Zod schema and
  `normalizePlanInput`. The defaults reproduce the original base cabinet, so `CONTRACT_VERSION` stays 1.
- A project is `cabinet` + `extraCabinets` (max 50). The engine plans each cabinet, prefixes part ids with `C<n>-` when
  there is more than one, nests all parts together and merges hardware. Error fields become `cabinets.<i>.<field>`.
- `Bom.totalCost` keeps its meaning (sheet goods + banding); hardware is added as `hardwareCost` and `grandTotal`.

## Consequences
- Old revisions export the same cut list and sheet costs; BOM CSV/PDF gain hardware lines and a grand total.
- The engine version moved to 0.4.0 because outputs for the same input changed (hardware, machining notes).
- A breaking change (renaming or removing a field) would still need contract 2 and a migration of stored revisions.
