# 0010 — Guillotine nesting with a deterministic multi-strategy search

Status: accepted (2026-12-16)

Panel saws and most beam saws in Indian workshops can only make edge-to-edge (guillotine) cuts, so layouts must be guillotine-feasible. The engine tries 30 deterministic strategy combinations (5 sort orders × 3 fit rules × 2 split rules) and keeps the one using the fewest sheets, tie-breaking on how tightly parts are packed. An **independent validator** re-checks every layout (bounds, kerf spacing, grain, recursive guillotine feasibility) and derives the cut sequence; a layout that fails validation is a bug, covered by property tests.

Not optimal: true minimum-sheet nesting is NP-hard. Results are reported as "optimised", never "optimal".
