//! Geometry and BOM invariants checked by an oracle written independently of
//! `nesting::validate_layout`, so a bug shared by the packer and its validator
//! cannot hide. Every check works on the public output only.

mod common;

use std::collections::BTreeMap;

use common::*;
use panelura_engine::nesting::nest_panels;
use panelura_engine::types::*;
use panelura_engine::units::mm;
use proptest::prelude::*;

/// Asserts every invariant a shop relies on and returns a description of the
/// first violation, if any.
fn check(panels: &[Panel], mats: &[SheetMaterial], cfg: &NestConfig, r: &NestResult) -> Result<(), String> {
    let kerf = mm(cfg.kerf_mm);
    let trim = mm(cfg.trim_mm);
    let by_id: BTreeMap<&str, &Panel> = panels.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut placed: BTreeMap<&str, i64> = BTreeMap::new();

    for s in &r.sheets {
        let mat = mats.iter().find(|m| m.id == s.material_id).ok_or("sheet of unknown material")?;
        // Bounds: full sheets lose the trim on all four edges; stock offcuts are used edge to edge.
        let (x0, y0, x1, y1) = match &s.offcut_id {
            None => {
                if s.sheet_length != mm(mat.sheet_length_mm) || s.sheet_width != mm(mat.sheet_width_mm) {
                    return Err(format!("sheet {} has the wrong stock size", s.index));
                }
                (trim, trim, s.sheet_length - trim, s.sheet_width - trim)
            }
            Some(id) => {
                let o = cfg.stock_offcuts.iter().find(|o| &o.id == id).ok_or("unknown stock offcut")?;
                if o.material_id != s.material_id || s.sheet_length != mm(o.length_mm) || s.sheet_width != mm(o.width_mm) {
                    return Err(format!("offcut sheet {} does not match stock offcut {id}", s.index));
                }
                (0, 0, s.sheet_length, s.sheet_width)
            }
        };
        if !(s.utilization.is_finite() && (0.0..=1.0).contains(&s.utilization)) {
            return Err(format!("sheet {} utilization {}", s.index, s.utilization));
        }
        for p in &s.placements {
            let panel = by_id.get(p.panel_id.as_str()).ok_or_else(|| format!("placement {} of unknown panel", p.key))?;
            if panel.material_id != s.material_id {
                return Err(format!("{} cut from the wrong material", p.key));
            }
            *placed.entry(panel.id.as_str()).or_default() += 1;
            let expect = if p.rotated { (panel.cut_width, panel.cut_length) } else { (panel.cut_length, panel.cut_width) };
            if (p.w, p.h) != expect {
                return Err(format!("{} placed at {}x{}, cut size is {:?}", p.key, p.w, p.h, expect));
            }
            if panel.grain == Grain::Length && mat.has_grain && p.rotated {
                return Err(format!("{} rotated against the grain", p.key));
            }
            if p.x < x0 || p.y < y0 || p.x + p.w > x1 || p.y + p.h > y1 {
                return Err(format!("{} at ({},{}) {}x{} outside ({x0},{y0})-({x1},{y1})", p.key, p.x, p.y, p.w, p.h));
            }
        }
        for (i, a) in s.placements.iter().enumerate() {
            for b in &s.placements[i + 1..] {
                let ox = a.x < b.x + b.w + kerf && b.x < a.x + a.w + kerf;
                let oy = a.y < b.y + b.h + kerf && b.y < a.y + a.h + kerf;
                if ox && oy {
                    return Err(format!("{} and {} closer than kerf {kerf} on sheet {}", a.key, b.key, s.index));
                }
            }
        }
        // Reported reusable offcuts must be real: inside the cut area and clear of every part.
        for o in &s.offcuts {
            if o.x < x0 || o.y < y0 || o.x + o.w > x1 || o.y + o.h > y1 || o.w <= 0 || o.h <= 0 {
                return Err(format!("offcut {o:?} outside sheet {}", s.index));
            }
            for p in &s.placements {
                if o.x < p.x + p.w && p.x < o.x + o.w && o.y < p.y + p.h && p.y < o.y + o.h {
                    return Err(format!("offcut {o:?} overlaps {} on sheet {}", p.key, s.index));
                }
            }
            // A reported offcut must survive the cut sequence in one piece.
            for c in &s.cuts {
                let (a0, a1, b0, b1) = match c.axis {
                    Axis::Y => (o.y, o.y + o.h, o.x, o.x + o.w),
                    Axis::X => (o.x, o.x + o.w, o.y, o.y + o.h),
                };
                let across = if kerf > 0 { a0 < c.at + kerf && c.at < a1 } else { a0 < c.at && c.at < a1 };
                if across && c.from < b1 && b0 < c.to {
                    return Err(format!("cut {} ({:?} at {}) splits offcut {o:?} on sheet {}", c.order, c.axis, c.at, s.index));
                }
            }
        }
    }
    // Conservation: every part exactly qty times, matched by panel id (not by key).
    for p in panels {
        let n = placed.get(p.id.as_str()).copied().unwrap_or(0);
        if n != p.qty {
            return Err(format!("{} placed {n} times, qty {}", p.id, p.qty));
        }
    }
    let idx: Vec<u32> = r.sheets.iter().map(|s| s.index).collect();
    if idx != (1..=r.sheets.len() as u32).collect::<Vec<_>>() {
        return Err(format!("sheet indexes {idx:?}"));
    }
    Ok(())
}

fn tenths(v: u32) -> f64 {
    v as f64 / 10.0
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(400))]

    /// Fractional sizes, fractional kerf, every level, random stock offcuts.
    #[test]
    fn oracle_holds_for_random_jobs(
        parts in prop::collection::vec((10u32..24_000, 10u32..12_000, 1i64..5, any::<bool>(), 0usize..3), 0..30),
        kerf in 0u32..=60,
        trim in 0u32..=300,
        level in prop::sample::select(vec![NestLevel::Basic, NestLevel::Standard, NestLevel::Advanced]),
        offcuts in prop::collection::vec((1u32..24_000, 1u32..12_000, 0usize..3), 0..6),
    ) {
        let mats = materials();
        let mat_ids = ["ply-18", "mdf-18", "plb-16"];
        let panels: Vec<Panel> = parts.iter().enumerate().map(|(i, &(l, w, q, g, m))| {
            panel(&format!("P{i}"), tenths(l), tenths(w), q, if g { Grain::Length } else { Grain::None }, mat_ids[m])
        }).collect();
        let mut cfg = nest_cfg();
        cfg.kerf_mm = tenths(kerf);
        cfg.trim_mm = tenths(trim);
        cfg.level = level;
        cfg.stock_offcuts = offcuts.iter().enumerate().map(|(i, &(l, w, m))| StockOffcut {
            id: format!("O{i}"), material_id: mat_ids[m].into(), length_mm: tenths(l), width_mm: tenths(w),
        }).collect();
        match nest_panels(&panels, &mats, &cfg) {
            Ok(r) => {
                prop_assert!(check(&panels, &mats, &cfg, &r).is_ok(), "{:?}", check(&panels, &mats, &cfg, &r));
                prop_assert_eq!(nest_panels(&panels, &mats, &cfg).unwrap(), r, "not deterministic");
            }
            Err(e) => prop_assert!(e.iter().all(|e| e.message.contains("does not fit")), "{:?}", e),
        }
    }

    /// A full plan reconciles: BOM sheet counts and part areas equal what the
    /// layouts show, and edge banding equals the banded edges of every panel.
    #[test]
    fn bom_reconciles_with_layouts(
        w in 300u32..1200, h in 300u32..2400, d in 300u32..650,
        shelves in 0u32..5, doors in 0u32..4, band_deduct in any::<bool>(),
    ) {
        let mut c = cabinet();
        c.width_mm = w as f64; c.height_mm = h as f64; c.depth_mm = d as f64;
        c.shelf_count = shelves as f64; c.door_count = doors as f64;
        c.edge_band_deduct_from_cut = band_deduct;
        let input = PlanInput { contract_version: CONTRACT_VERSION, cabinet: c, nest: nest_cfg(), extra_cabinets: vec![], layout: None };
        let Ok(out) = panelura_engine::plan(&input) else { return Ok(()); };
        let mats = panelura_engine::project_materials(&input).unwrap();
        prop_assert!(check(&out.cabinet.panels, &mats, &input.nest, &out.nest).is_ok(), "{:?}", check(&out.cabinet.panels, &mats, &input.nest, &out.nest));
        for line in &out.bom.materials {
            let layouts: Vec<_> = out.nest.sheets.iter().filter(|s| s.material_id == line.material_id).collect();
            prop_assert_eq!(line.sheets, layouts.iter().filter(|s| s.offcut_id.is_none()).count() as i64);
            let drawn: i64 = layouts.iter().flat_map(|s| &s.placements).map(|p| p.w * p.h).sum();
            prop_assert_eq!(line.part_area, drawn, "BOM part area vs drawn parts for {}", &line.material_id);
            prop_assert!((0..=10_000).contains(&line.waste_bp), "waste {}", line.waste_bp);
        }
        let allowance = mm(input.cabinet.edge_band_allowance_mm);
        let band: i64 = out.cabinet.panels.iter().map(|p| p.qty * p.edges.iter()
            .map(|e| allowance + if e.is_long() { p.finished_length } else { p.finished_width }).sum::<i64>()).sum();
        prop_assert_eq!(out.bom.edge_band_length, band);
    }
}

#[test]
fn zero_parts_give_zero_sheets() {
    let r = nest_panels(&[], &materials(), &nest_cfg()).unwrap();
    assert!(r.sheets.is_empty());
}

#[test]
fn extreme_aspect_ratio_parts_nest_or_fail_clearly() {
    // A 2400 x 1 mm strip and a 1 x 1 mm chip: tiny but valid.
    let panels = [
        panel("Strip", 2400.0, 1.0, 3, Grain::Length, "ply-18"),
        panel("Chip", 1.0, 1.0, 2, Grain::None, "mdf-18"),
    ];
    let r = nest_panels(&panels, &materials(), &nest_cfg()).unwrap();
    check(&panels, &materials(), &nest_cfg(), &r).unwrap();
    // 2421 mm long cannot fit 2420 usable, with grain: an error naming the part.
    let e = nest_panels(&[panel("Long", 2421.0, 1.0, 1, Grain::Length, "ply-18")], &materials(), &nest_cfg()).unwrap_err();
    assert!(e[0].message.contains("Long") && e[0].message.contains("does not fit"), "{e:?}");
}

/// Regression: parts were matched to stock offcuts by key (`id` or `id-N`), so
/// panel "A" (qty 2, keys A-1, A-2) and panel "A-1" shared a key and filling an
/// offcut with one of them silently dropped the other. Duplicate keys are now
/// refused up front.
#[test]
fn colliding_part_keys_are_refused_not_dropped() {
    let panels = [
        panel("A", 500.0, 400.0, 2, Grain::None, "mdf-18"),
        panel("A-1", 500.0, 400.0, 1, Grain::None, "mdf-18"),
    ];
    let mut cfg = nest_cfg();
    cfg.stock_offcuts = vec![StockOffcut { id: "O1".into(), material_id: "mdf-18".into(), length_mm: 510.0, width_mm: 410.0 }];
    match nest_panels(&panels, &materials(), &cfg) {
        Ok(r) => check(&panels, &materials(), &cfg, &r).unwrap(),
        Err(e) => assert!(e.iter().any(|e| e.field == "panels"), "{e:?}"),
    }
    let dup = [panel("X", 300.0, 300.0, 1, Grain::None, "mdf-18"), panel("X", 300.0, 300.0, 1, Grain::None, "mdf-18")];
    match nest_panels(&dup, &materials(), &cfg) {
        Ok(r) => assert_eq!(r.sheets.iter().map(|s| s.placements.len()).sum::<usize>(), 2),
        Err(e) => assert!(e.iter().any(|e| e.field == "panels"), "{e:?}"),
    }
}

/// Stress: run with `cargo test --release --test invariants -- --ignored --nocapture`.
/// Prints solver time per level for 500 / 1000 / 2000 mixed parts and checks the oracle.
#[test]
#[ignore]
fn stress_large_jobs() {
    let mats = materials();
    for n in [500usize, 1000, 2000] {
        // Deterministic pseudo-random mix (LCG), 1 part per panel id.
        let mut seed: u64 = 42;
        let mut next = |m: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % m };
        let panels: Vec<Panel> = (0..n).map(|i| {
            let l = 100 + next(2200) as u32; let w = 50 + next(1000) as u32;
            panel(&format!("P{i}"), l as f64, w as f64, 1, if next(2) == 0 { Grain::Length } else { Grain::None }, ["ply-18", "mdf-18"][next(2) as usize])
        }).collect();
        for level in [NestLevel::Basic, NestLevel::Standard, NestLevel::Advanced] {
            let mut cfg = nest_cfg(); cfg.level = level;
            let t = std::time::Instant::now();
            let r = nest_panels(&panels, &mats, &cfg).unwrap();
            let ms = t.elapsed().as_millis();
            check(&panels, &mats, &cfg, &r).unwrap();
            println!("STRESS n={n} level={level:?} sheets={} time_ms={ms}", r.sheets.len());
        }
    }
}

/// Regression: a doors-only cabinet 300 mm tall with a 150 mm toe kick made
/// 147 mm doors whose hinge cups were printed "at 100 / 47.1 mm" (second cup
/// below the first). Doors under the minimum height are now refused.
#[test]
fn short_doors_are_refused_not_mis_drilled() {
    let mut c = cabinet();
    c.width_mm = 300.0; c.height_mm = 300.0; c.depth_mm = 300.0; c.shelf_count = 0.0; c.door_count = 1.0;
    let e = panelura_engine::cabinet::build_cabinet(&c).unwrap_err();
    assert!(e.iter().any(|e| e.field == "heightMm" && e.message.contains("Doors would be only")), "{e:?}");
    // Just tall enough: hinge cups ascend and stay on the door.
    c.height_mm = 150.0 + 200.0 + c.door_gap_mm;
    let r = panelura_engine::cabinet::build_cabinet(&c).unwrap();
    assert!(r.panels.iter().any(|p| p.name == "Door"));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(6000))]

    /// Any cabinet inside the documented field limits either plans with every
    /// invariant intact or is refused with field errors: never a panic, never
    /// a zero/negative part, never a hinge cup off the door.
    #[test]
    fn any_in_range_cabinet_plans_or_is_refused(
        w in prop_oneof![3 => 150u32..=1300, 1 => 150u32..=2400], h in 300u32..=2400, d in 150u32..=800,
        toe in 0u32..=200, shelves in 0u32..=10, doors in 0u32..=6, gap in 0u32..=10,
        band in 0u32..=30, partitions in prop_oneof![3 => Just(0u32), 1 => 0u32..=4], drawers in prop_oneof![3 => Just(0u32), 1 => 0u32..=6], dfh in 80u32..=600,
        grooved in any::<bool>(), deduct in any::<bool>(), rotate_grain in any::<bool>(),
    ) {
        let mut c = cabinet();
        c.width_mm = w as f64; c.height_mm = h as f64; c.depth_mm = d as f64;
        c.toe_kick_height_mm = toe as f64; c.shelf_count = shelves as f64; c.door_count = doors as f64;
        c.door_gap_mm = gap as f64; c.edge_band_thickness_mm = band as f64 / 10.0;
        c.partition_count = partitions as f64; c.drawer_count = drawers as f64; c.drawer_front_height_mm = dfh as f64;
        c.back_type = if grooved { BackType::Grooved } else { c.back_type };
        c.edge_band_deduct_from_cut = deduct;
        if rotate_grain { c.carcass_material = mdf18(); }
        let input = PlanInput { contract_version: CONTRACT_VERSION, cabinet: c, nest: nest_cfg(), extra_cabinets: vec![], layout: None };
        match panelura_engine::plan(&input) {
            Err(e) => prop_assert!(!e.is_empty() && e.iter().all(|e| !e.field.is_empty() && !e.message.is_empty())),
            Ok(out) => {
                let mats = panelura_engine::project_materials(&input).unwrap();
                for p in &out.cabinet.panels {
                    prop_assert!(p.qty > 0 && p.cut_length > 0 && p.cut_width > 0 && p.finished_length > 0 && p.finished_width > 0, "{:?}", p);
                    if p.role == PanelRole::Door {
                        let m = &p.machining[0];
                        let at: Vec<f64> = m.split(" at ").nth(1).unwrap().split(" mm").next().unwrap()
                            .split(" / ").map(|v| v.parse().unwrap()).collect();
                        let fl = p.finished_length as f64 / 10.0;
                        prop_assert!(at.windows(2).all(|x| x[1] - x[0] >= 35.0) && at.iter().all(|&v| v >= 17.5 && v <= fl - 17.5), "{m} on {fl} mm door");
                    }
                }
                prop_assert!(check(&out.cabinet.panels, &mats, &input.nest, &out.nest).is_ok(), "{:?}", check(&out.cabinet.panels, &mats, &input.nest, &out.nest));
                prop_assert!(out.bom.grand_total >= 0 && out.bom.materials.iter().all(|m| (0..=10_000).contains(&m.waste_bp)));
            }
        }
    }
}
