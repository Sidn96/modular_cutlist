//! DXF (R12 / AC1009, ASCII) export of nested sheet layouts.
//!
//! Conventions (see docs/manufacturing/DXF.md):
//! - Units are millimetres ($INSUNITS = 4); 1 drawing unit = 1 mm, scale 1:1.
//! - Each sheet has its own origin at its bottom-left corner. X runs along the
//!   sheet length (and the grain), Y along the sheet width. Sheets are stacked
//!   along +Y in the file with a 200 mm gap so they never overlap.
//! - Layer SHEET: raw sheet outline (reference only, not a cut).
//! - Layer CUT: one closed polyline per part at its cut size. Parts are
//!   separated by the kerf, so no two outlines share an edge when kerf > 0.
//! - Layer LABEL: part key text (reference only, not machining).
//!
//! The engine has no drilling, groove or pocket geometry yet, so no DRILL,
//! DADO or POCKET layers are written.

use crate::types::{NestResult, SheetLayout};
use crate::units::Len;

pub const SHEET_GAP: Len = 2000; // 200 mm in tenths
pub const LAYERS: [(&str, u8); 3] = [("SHEET", 8), ("CUT", 1), ("LABEL", 3)];

/// Format a length in tenths of a mm as a DXF real in mm, exactly.
fn num(v: Len) -> String {
    let sign = if v < 0 { "-" } else { "" };
    let a = v.abs();
    format!("{sign}{}.{}", a / 10, a % 10)
}

struct Writer(String);

impl Writer {
    fn pair(&mut self, code: u16, value: &str) {
        self.0.push_str(&format!("{code:>3}\n{value}\n"));
    }
    fn polyline(&mut self, layer: &str, x: Len, y: Len, w: Len, h: Len) {
        self.pair(0, "POLYLINE");
        self.pair(8, layer);
        self.pair(66, "1");
        self.pair(10, "0.0");
        self.pair(20, "0.0");
        self.pair(30, "0.0");
        self.pair(70, "1"); // closed
        for (vx, vy) in [(x, y), (x + w, y), (x + w, y + h), (x, y + h)] {
            self.pair(0, "VERTEX");
            self.pair(8, layer);
            self.pair(10, &num(vx));
            self.pair(20, &num(vy));
            self.pair(30, "0.0");
        }
        self.pair(0, "SEQEND");
        self.pair(8, layer);
    }
    fn text(&mut self, layer: &str, cx: Len, cy: Len, height: Len, text: &str) {
        self.pair(0, "TEXT");
        self.pair(8, layer);
        self.pair(10, &num(cx));
        self.pair(20, &num(cy));
        self.pair(30, "0.0");
        self.pair(40, &num(height));
        // DXF text is a single line of printable characters.
        let clean: String = text
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();
        self.pair(1, &clean);
        self.pair(72, "1"); // centre
        self.pair(11, &num(cx));
        self.pair(21, &num(cy));
        self.pair(31, "0.0");
        self.pair(73, "2"); // middle
    }
}

/// Y offset of each sheet's origin in the combined drawing.
pub fn sheet_offsets(sheets: &[SheetLayout]) -> Vec<Len> {
    let mut y = 0;
    sheets
        .iter()
        .map(|s| {
            let at = y;
            y += s.sheet_width + SHEET_GAP;
            at
        })
        .collect()
}

pub fn nest_dxf(nest: &NestResult) -> String {
    let offsets = sheet_offsets(&nest.sheets);
    let max_x = nest
        .sheets
        .iter()
        .map(|s| s.sheet_length)
        .max()
        .unwrap_or(0);
    let max_y = nest
        .sheets
        .last()
        .zip(offsets.last())
        .map_or(0, |(s, o)| o + s.sheet_width);

    let mut w = Writer(String::new());
    w.pair(
        999,
        &format!("Panelura cut layouts, nesting {}", nest.version),
    );
    w.pair(0, "SECTION");
    w.pair(2, "HEADER");
    w.pair(9, "$ACADVER");
    w.pair(1, "AC1009");
    w.pair(9, "$INSUNITS");
    w.pair(70, "4");
    w.pair(9, "$EXTMIN");
    w.pair(10, "0.0");
    w.pair(20, "0.0");
    w.pair(30, "0.0");
    w.pair(9, "$EXTMAX");
    w.pair(10, &num(max_x));
    w.pair(20, &num(max_y));
    w.pair(30, "0.0");
    w.pair(0, "ENDSEC");

    w.pair(0, "SECTION");
    w.pair(2, "TABLES");
    w.pair(0, "TABLE");
    w.pair(2, "LTYPE");
    w.pair(70, "1");
    w.pair(0, "LTYPE");
    w.pair(2, "CONTINUOUS");
    w.pair(70, "0");
    w.pair(3, "Solid line");
    w.pair(72, "65");
    w.pair(73, "0");
    w.pair(40, "0.0");
    w.pair(0, "ENDTAB");
    w.pair(0, "TABLE");
    w.pair(2, "LAYER");
    w.pair(70, &LAYERS.len().to_string());
    for (name, colour) in LAYERS {
        w.pair(0, "LAYER");
        w.pair(2, name);
        w.pair(70, "0");
        w.pair(62, &colour.to_string());
        w.pair(6, "CONTINUOUS");
    }
    w.pair(0, "ENDTAB");
    w.pair(0, "ENDSEC");

    w.pair(0, "SECTION");
    w.pair(2, "ENTITIES");
    for (s, &oy) in nest.sheets.iter().zip(&offsets) {
        w.polyline("SHEET", 0, oy, s.sheet_length, s.sheet_width);
        w.text(
            "LABEL",
            s.sheet_length / 2,
            oy + s.sheet_width + 400,
            300,
            &format!("Sheet {} - {}", s.index, s.material_name),
        );
        for p in &s.placements {
            w.polyline("CUT", p.x, oy + p.y, p.w, p.h);
            let height = (p.w.min(p.h) / 5).clamp(50, 400);
            w.text("LABEL", p.x + p.w / 2, oy + p.y + p.h / 2, height, &p.key);
        }
    }
    w.pair(0, "ENDSEC");
    w.pair(0, "EOF");
    w.0
}

#[cfg(test)]
mod tests {
    use super::num;

    #[test]
    fn formats_tenths_exactly() {
        assert_eq!(num(0), "0.0");
        assert_eq!(num(25), "2.5");
        assert_eq!(num(24400), "2440.0");
        assert_eq!(num(-7), "-0.7");
    }
}
