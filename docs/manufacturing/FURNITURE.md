# Cabinet types, interiors and hardware (engine 0.4.0)

All rules live in `crates/engine/src/cabinet.rs` and are covered by `crates/engine/tests/furniture.rs`. Every dimension is
computed in integer tenths of a millimetre.

## Construction
- Sides run the full carcass height; top and bottom sit between the sides; the back is grooved or overlaid as before.
- **Partitions** (0–4) sit between top and bottom, in front of the back, full inner depth, splitting the inside into
  equal bays (minimum 150 mm). Shelves go in every bay; the count is per bay.
- **Hanging rail** sits in the left bay, sockets 60 mm below the top; that bay has no shelves. Needs a partition if the
  cabinet also has shelves.
- **Shelves** longer than 1200 mm are rejected (they sag): add a partition.
- **Wide backs** that don't fit one sheet (after a 25 mm margin a side) are split into equal vertical strips; the cut list
  says to back every joint with a partition or batten.

## Doors and drawers
- Up to 6 full-overlay doors, each 100–650 mm wide.
- Drawers (0–6) sit at the top. With doors below, each drawer front has the set height and the doors take the rest
  (doors at least 200 mm high). With no doors, the fronts share the full height.
- Drawer box: sides and ends from the carcass board, bottom from the back board fixed underneath. Box width = inner width
  − 2 × runner space (default 12.5 mm a side); box height = front height − 40 mm − bottom thickness (at least 60 mm);
  depth = the longest standard runner (250–600 mm in 50 mm steps) that fits 10 mm in front of the back.
- Drawers can't be combined with partitions or a hanging rail, and a full drawer stack has no shelves.

## Hardware
| Item | Rule |
|---|---|
| Concealed hinge (35 mm cup) | per door by door height: ≤ 900 → 2, ≤ 1600 → 3, ≤ 2000 → 4, else 5. Cups 100 mm from each end, the rest evenly spaced; centre 22.5 mm from the hinge edge. Check against the hinge maker's template. |
| Drawer runner | one pair per drawer, length as above |
| Handle | one per door and per drawer front |
| Shelf pin | four per shelf |
| Hanging rail | one per rail bay, bay width long, priced per metre |

Default prices (₹80 hinge, ₹350 runner pair, ₹60 handle, ₹2 shelf pin, ₹150/m rail) are examples, editable per cabinet.
The BOM shows sheet goods and banding, then hardware, then the total. Labour is not included.

## Multi-cabinet projects
A project holds up to 50 cabinets. Parts get a `C<n>-` prefix (e.g. `C2-P09`), all cabinets are nested together on shared
sheets, edge banding is priced per cabinet at its own rate, and identical hardware lines are summed. Two cabinets that use
the same material id with different sizes or prices are rejected, because they would be cut from one sheet type.
