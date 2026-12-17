mod common;

use common::*;
use panelura_engine::dxf::{nest_dxf, sheet_offsets};
use panelura_engine::nesting::{nest_panels, validate_layout};
use panelura_engine::types::*;

fn mixed_panels() -> Vec<Panel> {
    vec![
        panel("A", 1200.0, 580.0, 3, Grain::Length, "ply-18"),
        panel("B", 800.0, 400.0, 5, Grain::None, "ply-18"),
        panel("C", 560.0, 300.0, 7, Grain::None, "ply-18"),
        panel("D", 2000.0, 150.0, 2, Grain::Length, "ply-18"),
        panel("E", 350.0, 350.0, 6, Grain::None, "ply-18"),
    ]
}

fn nest_at(level: NestLevel) -> NestResult {
    let mut cfg = nest_cfg();
    cfg.level = level;
    nest_panels(&mixed_panels(), &materials(), &cfg).unwrap()
}

#[test]
fn every_level_gives_valid_layouts_and_places_every_part() {
    let total: i64 = mixed_panels().iter().map(|p| p.qty).sum();
    for level in [NestLevel::Basic, NestLevel::Standard, NestLevel::Advanced] {
        let n = nest_at(level);
        let placed: usize = n.sheets.iter().map(|s| s.placements.len()).sum();
        assert_eq!(placed as i64, total, "{level:?}");
        for s in &n.sheets {
            validate_layout(s).unwrap_or_else(|e| panic!("{level:?}: {e:?}"));
        }
    }
}

#[test]
fn higher_levels_never_use_more_sheets() {
    let b = nest_at(NestLevel::Basic).sheets.len();
    let s = nest_at(NestLevel::Standard).sheets.len();
    let a = nest_at(NestLevel::Advanced).sheets.len();
    assert!(s <= b && a <= s, "basic {b}, standard {s}, advanced {a}");
}

#[test]
fn missing_level_in_json_means_advanced() {
    let cfg: NestConfig = serde_json::from_str(
        r#"{"kerfMm":4,"trimMm":10,"minOffcutLengthMm":300,"minOffcutWidthMm":100}"#,
    )
    .unwrap();
    assert_eq!(cfg.level, NestLevel::Advanced);
}

/// Minimal independent reading of DXF group pairs (code, value).
fn pairs(dxf: &str) -> Vec<(i32, String)> {
    let lines: Vec<&str> = dxf.lines().collect();
    assert_eq!(lines.len() % 2, 0, "DXF must be code/value pairs");
    lines
        .chunks(2)
        .map(|c| (c[0].trim().parse().unwrap(), c[1].to_string()))
        .collect()
}

/// Closed polylines per layer as (x0, y0, x1, y1) in mm.
fn rects(dxf: &str, layer: &str) -> Vec<(f64, f64, f64, f64)> {
    let p = pairs(dxf);
    let mut out = vec![];
    let mut i = 0;
    while i < p.len() {
        if p[i] == (0, "POLYLINE".into()) {
            let mut j = i + 1;
            let mut lay = String::new();
            let mut closed = false;
            while p[j].0 != 0 {
                if p[j].0 == 8 {
                    lay = p[j].1.clone();
                }
                if p[j].0 == 70 {
                    closed = p[j].1.trim() == "1";
                }
                j += 1;
            }
            let mut vs = vec![];
            while p[j] == (0, "VERTEX".into()) {
                j += 1;
                let (mut x, mut y) = (0.0, 0.0);
                while p[j].0 != 0 {
                    if p[j].0 == 10 {
                        x = p[j].1.parse().unwrap();
                    }
                    if p[j].0 == 20 {
                        y = p[j].1.parse().unwrap();
                    }
                    j += 1;
                }
                vs.push((x, y));
            }
            assert_eq!(p[j], (0, "SEQEND".into()));
            if lay == layer {
                assert!(closed, "polyline on {layer} must be closed");
                assert_eq!(vs.len(), 4);
                let xs = vs.iter().map(|v| v.0);
                let ys = vs.iter().map(|v| v.1);
                out.push((
                    xs.clone().fold(f64::MAX, f64::min),
                    ys.clone().fold(f64::MAX, f64::min),
                    xs.fold(f64::MIN, f64::max),
                    ys.fold(f64::MIN, f64::max),
                ));
            }
            i = j;
        }
        i += 1;
    }
    out
}

#[test]
fn dxf_has_mm_units_layers_and_one_closed_outline_per_part() {
    let n = nest_at(NestLevel::Advanced);
    let dxf = nest_dxf(&n);
    let p = pairs(&dxf);
    let units = p.iter().position(|x| x.1 == "$INSUNITS").unwrap();
    assert_eq!(p[units + 1], (70, "4".into()));
    assert_eq!(p.last().unwrap(), &(0, "EOF".into()));
    for layer in ["SHEET", "CUT", "LABEL"] {
        assert!(p.contains(&(2, layer.into())), "layer {layer} declared");
    }
    for forbidden in ["DRILL", "DADO", "POCKET"] {
        assert!(!dxf.contains(forbidden), "no geometry for {forbidden}");
    }

    let sheets = rects(&dxf, "SHEET");
    let cuts = rects(&dxf, "CUT");
    assert_eq!(sheets.len(), n.sheets.len());
    assert_eq!(
        cuts.len(),
        n.sheets.iter().map(|s| s.placements.len()).sum::<usize>()
    );

    let offsets = sheet_offsets(&n.sheets);
    let kerf = n.sheets[0].kerf as f64 / 10.0;
    let mut k = 0;
    for (s, &oy) in n.sheets.iter().zip(&offsets) {
        let oy = oy as f64 / 10.0;
        let mine = &cuts[k..k + s.placements.len()];
        k += s.placements.len();
        for (r, pl) in mine.iter().zip(&s.placements) {
            // Exact geometry: same size as the placement, inside the sheet.
            assert_eq!(r.2 - r.0, pl.w as f64 / 10.0);
            assert_eq!(r.3 - r.1, pl.h as f64 / 10.0);
            assert!(r.0 >= 0.0 && r.2 <= s.sheet_length as f64 / 10.0);
            assert!(r.1 >= oy && r.3 <= oy + s.sheet_width as f64 / 10.0);
        }
        // No two outlines overlap or touch closer than the kerf.
        for a in 0..mine.len() {
            for b in a + 1..mine.len() {
                let (r, q) = (mine[a], mine[b]);
                let apart = r.2 + kerf <= q.0 + 1e-9
                    || q.2 + kerf <= r.0 + 1e-9
                    || r.3 + kerf <= q.1 + 1e-9
                    || q.3 + kerf <= r.1 + 1e-9;
                assert!(apart, "outlines {a} and {b} closer than kerf");
            }
        }
    }
}

#[test]
fn dxf_is_deterministic() {
    assert_eq!(
        nest_dxf(&nest_at(NestLevel::Advanced)),
        nest_dxf(&nest_at(NestLevel::Advanced))
    );
}
