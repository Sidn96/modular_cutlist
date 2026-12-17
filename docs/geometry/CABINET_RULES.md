# Cabinet geometry rules (engine v0.2)

Source of truth: `crates/engine/src/cabinet.rs`. Hand-checked reference values: `crates/engine/tests/cabinet.rs`.

All lengths are stored as integers in **tenths of a millimetre**. Inputs in mm are converted once (`units::mm`, rounding half away from zero with a 1e-6 nudge so values such as 596.55 do not fall to 596.5 through binary error).

## Symbols
`W, H, D` outer width, height, depth · `t` carcass thickness · `bt` back thickness · `toe` toe-kick height · `Hc = H − toe` carcass height · `g` groove depth · `s` groove distance from rear edge · `band` edge-band thickness.

## Construction
Sides run full carcass height. Top and bottom sit **between** the sides. The carcass stands on a separate plinth board set back from the front.

| Panel | Qty | Finished length × width | Banded edges |
|---|---|---|---|
| P01 Side | 2 | `Hc × Dc` | front long edge (L1) |
| P02 Top | 1 | `(W − 2t) × Dc` | L1 |
| P03 Bottom | 1 | `(W − 2t) × Dc` | L1 |
| P04 Back, grooved | 1 | `(Hc − 2t + 2g − 1) × (W − 2t + 2g − 1)` | — |
| P04 Back, overlay | 1 | `Hc × W` | — |
| P05 Shelf | n | `(W − 2t − shelfClearance) × (D − shelfFrontSetback − backZone)` | L1 |
| P06 Door | 1–2 | `(Hc − gap) × ((W − gap·doors) / doors)` | all four |
| P07 Plinth | 1 | `W × toe` | — |

- `Dc = D` with a grooved back; `Dc = D − bt` with an overlay back (the back covers the rear edges).
- Grooved back: 1 mm total clearance (0.5 mm each side) to the groove bottoms. Groove width = `bt + 0.5`.
- `backZone = s + bt` (grooved) or `bt` (overlay).
- Shelves are spaced so the `n + 1` clear openings are equal to within 0.1 mm.

## Cut size vs finished size
When "take band thickness off the cut size" is on, each banded edge reduces the cut size across that edge by `band`. A banded long edge (L1/L2) reduces the **width**; a banded short edge (W1/W2) reduces the **length**. Edge-band length per panel = edge length + allowance per banded edge, times quantity.

## Validation (refuses to build rather than producing nonsense)
Width ≥ `2t + 100`; carcass interior ≥ 100; groove 0 < g < t; back leaves ≥ 100 mm usable depth; shelf openings ≥ 80 mm; shelves ≥ 100 mm deep; door width 100–650 mm; toe-kick setback fits. Messages are written for the workshop, e.g. "Too many shelves: openings would be 62.0 mm (minimum 80)".

## Not modelled yet
Hinge cup positions (machining note says "per hardware rules (not yet configured)"), drawers, corner units, shared sides between cabinets, minifix/dowel boring, shelf-pin holes.
