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

## Blind corner unit

A base or wall cabinet with `blindWidthMm > 0` has a fixed blind panel (part `P13`, role `blindPanel`) on `blindSide`, and its doors share the rest of the front: door width = (width − blind − gap × doors) / doors. The blind panel is door-height and `blind − gap` wide. Rules: blind ≥ 100 mm; at least 100 mm (plus the door gap) of opening left; at least one door; no drawers. The preset is 1050 wide with a 600 mm blind. The editor warns when a side-wall run stands in front of a corner cabinet that has no blind panel of at least that run's depth plus the door gap on that side.

Not built: the L-shaped (diagonal) corner carcass and corner hardware (carousels, magic corners).

## Finish (laminate)

`finish.exterior` and `finish.interior` take a laminate material (any catalog material up to 3 mm thick; thicker is refused). For each board piece the engine adds laminate pieces (`L-<part>-E` outer, `L-<part>-I` inner), sized to the finished part plus `overhangMm` on every side (default 5 mm), trimmed flush after pressing. Faces per piece:

| Part | Outer | Inner |
|---|---|---|
| Door, drawer front, blind panel | 1 | 1 |
| Plinth, filler | 1 | 0 |
| Top, bottom, shelf, partition | 0 | 2 |
| Side | one per exposed side (`exposedSides`) | the rest |

Backs get no laminate. Laminate pieces are nested on their own sheets like any other material and priced in the BOM. Acrylic, PU and veneer sheets can be added as materials the same way; paint/PU process cost is not modelled. Laminate thickness is not added to the board in part sizes or the 3D view.

## Room layout

`layout` (optional) places the project's cabinets on 1–3 walls: a back wall (required) and optional left and right walls. Each cabinet has a wall and a height from the floor (wall units default to 1450 mm). Cabinets on the same wall and tier (floor or raised) form a run in project order, starting from the left corner on the back wall and from the back-wall corner on side walls; a side run starts in front of the deepest back-wall cabinet of the same tier. A run longer than the free wall is an error on that wall. A leftover gap up to `maxFillerMm` (default 150) gets a filler strip (`F<n>`, carcass board, laminated if the run is) to scribe on site; a bigger gap is left open and reported. Countertop length = the floor runs plus their fillers; `countertopPricePerMeter` adds it to the BOM.

Openings (windows, doors, pipes, sockets) are stored on walls and shown in the editor, but cabinets are not moved around them.

## Labels and cut records

`labels.pdf` exports (Basic and up, with PDF export) print one label per cut part in sheet order: part key, name, cut size, material, edge banding, grain, sheet number and project revision, plus a QR code that opens the part in the project (`?part=` highlights it in the cut list; signed-in team members only). Formats: A4 24-up (70×37 mm), A4 65-up (38.1×21.2 mm; key, size and band only) and 100×50 mm thermal.

Stock offcuts (Professional+, "Use offcuts in stock") are tried first, largest first, for each material, but only kept when they lower the number of new sheets that material needs; otherwise they stay in stock for a job where they help. The BOM shows how many offcuts were used and the money saved: the sheets avoided × the sheet price.

"Mark revision N as cut" (Professional+, full inventory) re-plans the saved revision, marks the stock offcuts it used as consumed, adds every usable offcut it produced to inventory, and can optionally take the new sheets off stock. Each revision can be marked once.

## Site measurement

`/measure` works on a phone without signal once the app has been opened online: sites, rooms (one wall, L, U), wall lengths and heights, and openings are saved in the browser on that device. "Create project from this room" (online, signed in) makes a project whose room layout has those walls.

