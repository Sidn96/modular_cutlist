# Sheet nesting and cutting

Source: `crates/engine/src/nesting.rs` · Decision: [ADR 0010](../decisions/0010-guillotine-nesting.md).

- **Guillotine only**: every layout can be cut with edge-to-edge saw cuts. The validator proves this recursively and outputs the cut sequence (rips first).
- **Kerf** is kept between every pair of parts and between parts and trimmed edges. Exact fits are tested (`1208` fits where `1209` must not).
- **Trim** is removed from all four sheet edges first.
- **Grain**: parts whose grain is "along length" are placed with their length along the sheet's grain and are never rotated. Parts on boards without grain may rotate.
- **Offcuts** at least `minOffcutLength × minOffcutWidth` are reported for reuse; waste % counts whole sheets bought.
- Materials are nested separately (a 8 mm back never shares an 18 mm sheet).
- Results are deterministic: same input → byte-identical layout.

## Machine compatibility
No CNC/beam-saw post-processor has been tested on a real machine. DXF export is planned and will only be offered per tested machine profile. Until then, outputs are for manual panel saws and for import into the shop's own software via CSV.
