# DXF export

`layout.dxf` is produced by the Rust engine (`crates/engine/src/dxf.rs`) from the same nesting result shown on screen.

## Format
- AutoCAD R12 ASCII (`$ACADVER AC1009`), the most widely readable DXF dialect.
- Units: millimetres (`$INSUNITS = 4`). Coordinates are exact: the engine works in tenths of a millimetre and prints them as decimals.
- Layers: `SHEET` (sheet outlines, colour 8), `CUT` (one part outline each, colour 1), `LABEL` (part id and size text, colour 3).
- Every outline is a closed `POLYLINE` (flag 70 = 1) with four `VERTEX` entities, wound in a consistent direction.
- Sheets are laid out one above another along +Y with a 200 mm gap, sheet 1 at the origin. Part outlines sit inside their sheet
  at the positions the nesting chose, with the configured kerf and edge trim between them.

## What it does not contain
- No drilling, grooves, dados, pockets, hinge cups or edge-banding geometry — the engine does not model them yet.
- No tool paths, lead-ins, tabs, cut order or machine code. It is a **layout for CAM software**, not a machine program.

## Verification
- Engine tests (`crates/engine/tests/dxf_and_levels.rs`): units header, layer table, one closed outline per placed part,
  outlines never closer than the kerf, deterministic output.
- API test (`apps/api/test/entitlements.test.ts`): the downloaded file is parsed with an independent parser (`dxf-parser`)
  and every CUT polyline is checked against the engine's placements.
- **Not verified**: import into specific CAM packages or cutting on a real machine. Panelura does not claim compatibility with
  any particular CNC machine or controller. Run a test cut on your machine before production use.

## Plan limits
Starter: 20 DXF exports per calendar month. Professional and Workshop: full (subject to the fair-use export ceiling of
3,000 exports per month). Free and Basic: not available. Enforced by the API.
