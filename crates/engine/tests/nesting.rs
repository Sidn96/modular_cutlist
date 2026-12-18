mod common;

use common::*;
use panelura_engine::cabinet::build_cabinet;
use panelura_engine::nesting::{nest_panels, validate_layout};
use panelura_engine::types::*;
use proptest::prelude::*;

fn nest(
    panels: &[Panel],
    f: impl FnOnce(&mut NestConfig),
) -> Result<NestResult, Vec<panelura_engine::error::ValidationError>> {
    let mut cfg = nest_cfg();
    f(&mut cfg);
    nest_panels(panels, &materials(), &cfg)
}

fn sheets(panels: &[Panel], f: impl FnOnce(&mut NestConfig)) -> Vec<SheetLayout> {
    nest(panels, f).unwrap_or_else(|e| panic!("{e:?}")).sheets
}

fn reference_panels(carcass: SheetMaterial) -> Vec<Panel> {
    let mut c = cabinet();
    c.carcass_material = carcass;
    build_cabinet(&c).unwrap().panels
}

#[test]
fn reference_places_every_part_once() {
    let panels = reference_panels(ply18());
    let placed: usize = sheets(&panels, |_| {})
        .iter()
        .map(|s| s.placements.len())
        .sum();
    assert_eq!(placed as i64, panels.iter().map(|p| p.qty).sum::<i64>());
}

#[test]
fn reference_grained_ply_needs_two_sheets() {
    // Regression: with grain fixed, 720 + 564 + 564 + 562 + 3 kerfs = 2422 > 2420 usable.
    let mut ids: Vec<String> = sheets(&reference_panels(ply18()), |_| {})
        .into_iter()
        .map(|s| s.material_id)
        .collect();
    ids.sort();
    assert_eq!(ids, ["ply-18", "ply-18", "ply-8"]);
}

#[test]
fn reference_mdf_fits_one_sheet_when_rotation_allowed() {
    let n = sheets(&reference_panels(mdf18()), |_| {})
        .iter()
        .filter(|s| s.material_id == "mdf-18")
        .count();
    assert_eq!(n, 1);
}

#[test]
fn reference_sheets_validate_with_cut_sequence() {
    for s in sheets(&reference_panels(ply18()), |_| {}) {
        let cuts = validate_layout(&s).unwrap();
        assert_eq!(cuts, s.cuts);
        assert!(cuts.len() + 1 >= s.placements.len());
    }
}

#[test]
fn grain_parts_never_rotated() {
    for s in sheets(&reference_panels(ply18()), |_| {})
        .iter()
        .filter(|s| s.material_id == "ply-18")
    {
        assert!(s.placements.iter().all(|p| !p.rotated));
    }
}

#[test]
fn deterministic() {
    let panels = reference_panels(ply18());
    assert_eq!(sheets(&panels, |_| {}), sheets(&panels, |_| {}));
}

#[test]
fn kerf_exact_fit() {
    // 2440 - 2*10 trim = 2420 usable: 1208 + 4 + 1208 = 2420 fits, 1209 does not.
    assert_eq!(
        sheets(
            &[panel("A", 1208.0, 1190.0, 2, Grain::None, "mdf-18")],
            |_| {}
        )
        .len(),
        1
    );
    assert_eq!(
        sheets(
            &[panel("A", 1209.0, 1190.0, 2, Grain::None, "mdf-18")],
            |_| {}
        )
        .len(),
        2
    );
}

#[test]
fn zero_kerf_and_trim_use_whole_sheet() {
    let p = [panel("A", 1220.0, 1220.0, 2, Grain::None, "mdf-18")];
    assert_eq!(
        sheets(&p, |c| {
            c.kerf_mm = 0.0;
            c.trim_mm = 0.0;
        })
        .len(),
        1
    );
}

#[test]
fn oversize_part_rejected_clearly() {
    let e = nest(
        &[panel("Huge", 2500.0, 600.0, 1, Grain::None, "mdf-18")],
        |_| {},
    )
    .unwrap_err();
    assert!(e[0].message.contains("does not fit"), "{e:?}");
}

#[test]
fn rotates_no_grain_part_to_fit() {
    let s = sheets(
        &[panel("Tall", 1100.0, 2000.0, 1, Grain::None, "mdf-18")],
        |_| {},
    );
    assert!(s[0].placements[0].rotated);
}

#[test]
fn refuses_to_rotate_grain_part() {
    assert!(nest(
        &[panel("Tall", 1100.0, 2000.0, 1, Grain::Length, "ply-18")],
        |_| {}
    )
    .is_err());
}

#[test]
fn ignores_grain_on_board_without_grain() {
    let s = sheets(
        &[panel("Tall", 1100.0, 2000.0, 1, Grain::Length, "mdf-18")],
        |_| {},
    );
    assert!(s[0].placements[0].rotated);
}

#[test]
fn offcuts_inside_trimmed_sheet() {
    let s = &sheets(
        &[panel("A", 600.0, 400.0, 1, Grain::None, "mdf-18")],
        |_| {},
    )[0];
    assert!(!s.offcuts.is_empty());
    for o in &s.offcuts {
        assert!(o.x + o.w <= s.sheet_length - s.trim && o.y + o.h <= s.sheet_width - s.trim);
    }
}

#[test]
fn rejects_bad_nest_config() {
    let e = nest(&[panel("A", 100.0, 100.0, 1, Grain::None, "mdf-18")], |c| {
        c.kerf_mm = f64::NAN
    })
    .unwrap_err();
    assert_eq!(e[0].field, "kerfMm");
}

fn layout(placements: Vec<Placement>, kerf: i64) -> SheetLayout {
    SheetLayout {
        index: 1,
        material_id: "m".into(),
        material_name: "m".into(),
        sheet_length: 300,
        sheet_width: 300,
        trim: 0,
        kerf,
        placements,
        offcuts: vec![],
        cuts: vec![],
        utilization: 0.0,
        offcut_id: None,
    }
}

fn pl(key: &str, x: i64, y: i64, w: i64, h: i64) -> Placement {
    Placement {
        key: key.into(),
        panel_id: key.into(),
        label: key.into(),
        x,
        y,
        w,
        h,
        rotated: false,
        grain: false,
    }
}

#[test]
fn validator_catches_overlap() {
    assert!(validate_layout(&layout(
        vec![pl("a", 0, 0, 100, 100), pl("b", 50, 50, 100, 100)],
        0
    ))
    .is_err());
}

#[test]
fn validator_catches_kerf_violation() {
    assert!(validate_layout(&layout(
        vec![pl("a", 0, 0, 100, 100), pl("b", 102, 0, 100, 100)],
        4
    ))
    .is_err());
}

#[test]
fn validator_catches_out_of_bounds() {
    assert!(validate_layout(&layout(vec![pl("a", 250, 0, 100, 100)], 0)).is_err());
}

#[test]
fn validator_catches_rotation_against_grain() {
    let mut p = pl("a", 0, 0, 100, 100);
    p.rotated = true;
    p.grain = true;
    assert!(validate_layout(&layout(vec![p], 0)).is_err());
}

#[test]
fn validator_rejects_pinwheel() {
    let pinwheel = vec![
        pl("a", 0, 0, 200, 100),
        pl("b", 200, 0, 100, 200),
        pl("c", 100, 200, 200, 100),
        pl("d", 0, 100, 100, 200),
    ];
    let e = validate_layout(&layout(pinwheel, 0)).unwrap_err();
    assert!(e[0].message.contains("straight edge-to-edge"));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Any part set nests into layouts that pass validation, place every part
    /// exactly once, and come out identical on a second run.
    #[test]
    fn random_parts_always_valid(
        parts in prop::collection::vec((50u32..2000, 50u32..1100, 1i64..4, any::<bool>(), any::<bool>()), 1..25),
        kerf in 0u32..6,
        trim in 0u32..15,
    ) {
        let panels: Vec<Panel> = parts.iter().enumerate().map(|(i, &(l, w, q, grain, ply))| {
            panel(&format!("P{i}"), l as f64, w as f64, q, if grain { Grain::Length } else { Grain::None }, if ply { "ply-18" } else { "mdf-18" })
        }).collect();
        let cfg = |c: &mut NestConfig| { c.kerf_mm = kerf as f64; c.trim_mm = trim as f64; };
        match nest(&panels, cfg) {
            Err(e) => prop_assert!(e.iter().all(|e| e.message.contains("does not fit")), "{:?}", e),
            Ok(r) => {
                let placed: usize = r.sheets.iter().map(|s| s.placements.len()).sum();
                prop_assert_eq!(placed as i64, panels.iter().map(|p| p.qty).sum::<i64>());
                for s in &r.sheets { prop_assert!(validate_layout(s).is_ok()); }
                prop_assert_eq!(nest(&panels, cfg).unwrap(), r);
            }
        }
    }
}
