mod common;

use common::*;
use panelura_engine::cabinet::build_cabinet;
use panelura_engine::types::*;
use panelura_engine::units::fmt_mm;
use std::collections::HashMap;

fn build(f: impl FnOnce(&mut CabinetConfig)) -> CabinetResult {
    let mut c = cabinet();
    f(&mut c);
    build_cabinet(&c).unwrap_or_else(|e| panic!("{e:?}"))
}

fn by_id(r: &CabinetResult) -> HashMap<String, Panel> {
    r.panels.iter().map(|p| (p.id.clone(), p.clone())).collect()
}

/// (qty, "finished LxW", "cut LxW") in mm, for readable fixtures.
fn summary(p: &Panel) -> (i64, String, String) {
    (
        p.qty,
        format!("{}x{}", fmt_mm(p.finished_length), fmt_mm(p.finished_width)),
        format!("{}x{}", fmt_mm(p.cut_length), fmt_mm(p.cut_width)),
    )
}

fn s(q: i64, f: &str, c: &str) -> (i64, String, String) {
    (q, f.into(), c.into())
}

fn error_fields(f: impl FnOnce(&mut CabinetConfig)) -> Vec<String> {
    let mut c = cabinet();
    f(&mut c);
    match build_cabinet(&c) {
        Ok(_) => vec![],
        Err(e) => e.into_iter().map(|e| e.field).collect(),
    }
}

// Hand-calculated reference: carcass height 870 - 150 = 720, inner width 600 - 2*18 = 564.
#[test]
fn reference_sides() {
    assert_eq!(
        summary(&by_id(&build(|_| {}))["P01"]),
        s(2, "720x560", "720x559")
    );
}

#[test]
fn reference_top_bottom_between_sides() {
    let p = by_id(&build(|_| {}));
    assert_eq!(summary(&p["P02"]), s(1, "564x560", "564x559"));
    assert_eq!(summary(&p["P03"]), s(1, "564x560", "564x559"));
}

#[test]
fn reference_grooved_back() {
    // height 720 - 36 + 16 - 1 = 699, width 564 + 16 - 1 = 579
    let p = by_id(&build(|_| {}));
    assert_eq!(summary(&p["P04"]), s(1, "699x579", "699x579"));
    assert!(p["P04"].edges.is_empty());
}

#[test]
fn reference_shelf() {
    // length 564 - 2 = 562; depth 560 - 12 - 8 - 20 = 520
    assert_eq!(
        summary(&by_id(&build(|_| {}))["P05"]),
        s(1, "562x520", "562x519")
    );
}

#[test]
fn reference_doors() {
    // width (600 - 2*3) / 2 = 297, height 720 - 3 = 717, banded all round
    assert_eq!(
        summary(&by_id(&build(|_| {}))["P06"]),
        s(2, "717x297", "715x295")
    );
}

#[test]
fn reference_plinth() {
    assert_eq!(
        summary(&by_id(&build(|_| {}))["P07"]),
        s(1, "600x150", "600x150")
    );
}

#[test]
fn reference_edge_band_length() {
    // 2*(720+50) + 2*(564+50) + (562+50) + 2*(2*(717+50) + 2*(297+50)) = 7836
    assert_eq!(fmt_mm(build(|_| {}).edge_band_length), "7836");
}

#[test]
fn reference_groove_machining_note() {
    assert_eq!(
        by_id(&build(|_| {}))["P01"].machining[0],
        "Groove 8.5 wide x 8 deep, 12 from rear edge"
    );
}

#[test]
fn overlay_back_shortens_carcass() {
    let p = by_id(&build(|c| c.back_type = BackType::Overlay));
    assert_eq!(summary(&p["P01"]), s(2, "720x552", "720x551"));
    assert_eq!(summary(&p["P04"]), s(1, "720x600", "720x600"));
    assert_eq!(fmt_mm(p["P05"].finished_width), "532");
}

#[test]
fn band_not_deducted_keeps_cut_equal_to_finished() {
    for p in build(|c| c.edge_band_deduct_from_cut = false).panels {
        assert_eq!(
            (p.cut_length, p.cut_width),
            (p.finished_length, p.finished_width)
        );
    }
}

#[test]
fn half_mm_band_is_exact() {
    let p = by_id(&build(|c| c.edge_band_thickness_mm = 0.5));
    assert_eq!(summary(&p["P06"]), s(2, "717x297", "716x296"));
}

#[test]
fn plain_box() {
    let r = build(|c| {
        c.toe_kick_height_mm = 0.0;
        c.door_count = 0.0;
        c.shelf_count = 0.0;
    });
    let ids: Vec<&str> = r.panels.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(ids, ["P01", "P02", "P03", "P04"]);
    assert_eq!(fmt_mm(r.panels[0].finished_length), "870");
}

#[test]
fn single_door() {
    let p = by_id(&build(|c| {
        c.width_mm = 450.0;
        c.door_count = 1.0;
    }));
    assert_eq!(fmt_mm(p["P06"].finished_width), "447");
}

#[test]
fn sixteen_mm_board_changes_dependents() {
    let p = by_id(&build(|c| c.carcass_material = plb16()));
    assert_eq!(fmt_mm(p["P02"].finished_length), "568");
    assert_eq!(fmt_mm(p["P04"].finished_width), "583");
}

#[test]
fn shelves_evenly_spaced() {
    let r = build(|c| c.shelf_count = 3.0);
    let ys: Vec<i64> = r
        .boxes
        .iter()
        .filter(|b| b.role == PanelRole::Shelf)
        .map(|b| b.y)
        .collect();
    let mut edges = vec![1500 + 180];
    for y in ys {
        edges.push(y);
        edges.push(y + 180);
    }
    edges.push(8700 - 180);
    let openings: Vec<i64> = edges.chunks(2).map(|c| c[1] - c[0]).collect();
    assert!(
        openings.iter().max().unwrap() - openings.iter().min().unwrap() <= 1,
        "{openings:?}"
    );
}

#[test]
fn deterministic() {
    assert_eq!(build(|_| {}), build(|_| {}));
}

#[test]
fn positive_cut_sizes() {
    for n in [0.0, 2.0, 5.0] {
        for p in build(|c| c.shelf_count = n).panels {
            assert!(p.cut_length > 0 && p.cut_width > 0);
        }
    }
}

type Case = (
    &'static str,
    Box<dyn FnOnce(&mut CabinetConfig)>,
    &'static str,
);

#[test]
fn rejects_impossible_cabinets() {
    let cases: Vec<Case> = vec![
        ("too narrow", Box::new(|c| c.width_mm = 120.0), "widthMm"),
        (
            "not a number",
            Box::new(|c| c.depth_mm = f64::NAN),
            "depthMm",
        ),
        (
            "groove as deep as board",
            Box::new(|c| c.groove_depth_mm = 18.0),
            "grooveDepthMm",
        ),
        (
            "grooved without groove",
            Box::new(|c| c.groove_depth_mm = 0.0),
            "grooveDepthMm",
        ),
        (
            "shelves too close",
            Box::new(|c| c.shelf_count = 8.0),
            "shelfCount",
        ),
        (
            "fractional shelves",
            Box::new(|c| c.shelf_count = 1.5),
            "shelfCount",
        ),
        (
            "single door too wide",
            Box::new(|c| {
                c.width_mm = 900.0;
                c.door_count = 1.0;
            }),
            "doorCount",
        ),
        (
            "toe kick eats carcass",
            Box::new(|c| {
                c.height_mm = 300.0;
                c.toe_kick_height_mm = 200.0;
            }),
            "heightMm",
        ),
        (
            "zero thickness material",
            Box::new(|c| c.carcass_material.thickness_mm = 0.0),
            "carcassMaterial",
        ),
    ];
    for (name, f, field) in cases {
        assert!(error_fields(f).contains(&field.to_string()), "{name}");
    }
}
