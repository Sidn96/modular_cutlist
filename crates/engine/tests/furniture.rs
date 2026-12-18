//! Wardrobes, drawers, hardware and multi-cabinet projects.
mod common;

use common::*;
use panelura_engine::cabinet::{build_cabinet, hinges_per_door};
use panelura_engine::types::*;
use panelura_engine::units::{fmt_mm, mm};
use panelura_engine::{plan, plan_json};
use std::collections::HashMap;

fn by_id(r: &CabinetResult) -> HashMap<String, Panel> {
    r.panels.iter().map(|p| (p.id.clone(), p.clone())).collect()
}

fn size(p: &Panel) -> String {
    format!("{}x{}", fmt_mm(p.finished_length), fmt_mm(p.finished_width))
}

fn wardrobe() -> CabinetConfig {
    let mut c = cabinet();
    c.name = "Wardrobe 1800".into();
    c.width_mm = 1800.0;
    c.height_mm = 2100.0;
    c.depth_mm = 600.0;
    c.toe_kick_height_mm = 100.0;
    c.partition_count = 2.0;
    c.hanging_rail = true;
    c.shelf_count = 4.0;
    c.door_count = 3.0;
    c
}

fn drawer_base() -> CabinetConfig {
    let mut c = cabinet();
    c.drawer_count = 1.0;
    c
}

fn wall_unit() -> CabinetConfig {
    let mut c = cabinet();
    c.name = "Wall 800".into();
    c.width_mm = 800.0;
    c.height_mm = 720.0;
    c.depth_mm = 320.0;
    c.toe_kick_height_mm = 0.0;
    c.shelf_count = 2.0;
    c
}

fn hw(r: &CabinetResult, kind: HardwareKind) -> (i64, String) {
    let l = r
        .hardware
        .iter()
        .find(|h| h.kind == kind)
        .expect("hardware line");
    (l.qty, l.spec.clone())
}

/// No two solid parts may occupy the same space. The back is skipped: a
/// grooved back sits inside the grooves of the sides by design.
fn assert_no_overlaps(r: &CabinetResult) {
    let solid: Vec<&AssemblyBox> = r
        .boxes
        .iter()
        .filter(|b| b.role != PanelRole::Back)
        .collect();
    for (i, a) in solid.iter().enumerate() {
        for b in &solid[i + 1..] {
            let apart = a.x + a.sx <= b.x
                || b.x + b.sx <= a.x
                || a.y + a.sy <= b.y
                || b.y + b.sy <= a.y
                || a.z + a.sz <= b.z
                || b.z + b.sz <= a.z;
            assert!(apart, "{} overlaps {}", a.panel_id, b.panel_id);
        }
    }
}

#[test]
fn old_saved_designs_without_new_fields_still_plan() {
    let mut json = serde_json::to_value(PlanInput {
        contract_version: CONTRACT_VERSION,
        cabinet: cabinet(),
        nest: nest_cfg(),
        extra_cabinets: vec![],
        layout: None,
    })
    .unwrap();
    let cab = json["cabinet"].as_object_mut().unwrap();
    for k in [
        "partitionCount",
        "hangingRail",
        "drawerCount",
        "drawerFrontHeightMm",
        "drawerSideClearanceMm",
        "hardware",
    ] {
        cab.remove(k);
    }
    json.as_object_mut().unwrap().remove("extraCabinets");
    let out: serde_json::Value = serde_json::from_str(&plan_json(&json.to_string())).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["value"]["bom"]["totalCost"], 759_403);
    assert_eq!(
        out["value"]["cabinet"]["panels"].as_array().unwrap().len(),
        7
    );
}

#[test]
fn hinge_count_follows_door_height() {
    assert_eq!(hinges_per_door(717.0), 2);
    assert_eq!(hinges_per_door(900.0), 2);
    assert_eq!(hinges_per_door(1200.0), 3);
    assert_eq!(hinges_per_door(1997.0), 4);
    assert_eq!(hinges_per_door(2200.0), 5);
}

#[test]
fn reference_cabinet_hardware_and_hinge_positions() {
    let r = build_cabinet(&cabinet()).unwrap();
    assert_eq!(hw(&r, HardwareKind::Hinge).0, 4);
    assert_eq!(hw(&r, HardwareKind::Handle).0, 2);
    assert_eq!(hw(&r, HardwareKind::ShelfSupport).0, 4);
    let door = &by_id(&r)["P06"];
    assert!(
        door.machining[0].contains("2 x 35 mm"),
        "{:?}",
        door.machining
    );
    assert!(
        door.machining[0].contains("at 100 / 617 mm from the bottom"),
        "{:?}",
        door.machining
    );
    assert_no_overlaps(&r);
}

#[test]
fn wardrobe_partitions_rail_and_shelves() {
    let r = build_cabinet(&wardrobe()).unwrap();
    let p = by_id(&r);
    // Carcass 2000 high; partitions sit between top and bottom in front of the 8 mm back set 12 mm in.
    assert_eq!(size(&p["P08"]), "1964x580");
    assert_eq!(p["P08"].qty, 2);
    // Bays: (1764 - 2 x 18) / 3 = 576; shelves only in the two bays without the rail.
    assert_eq!(size(&p["P05"]), "574x560");
    assert_eq!(p["P05"].qty, 8);
    assert_eq!(fmt_mm(p["P02"].finished_length), "1764");
    // A 1779 mm wide back can't come from one 1220 mm sheet: two strips.
    assert_eq!(p["P04"].qty, 2);
    assert_eq!(size(&p["P04"]), "1979x889.5");
    assert!(p["P04"].machining[0].starts_with("Back in 2 strips"));
    // 3 doors of (1800 - 9) / 3 = 597, 1997 high -> 4 hinges each.
    assert_eq!(size(&p["P06"]), "1997x597");
    assert!(
        p["P06"].machining[0].contains("at 100 / 699 / 1298 / 1897 mm"),
        "{:?}",
        p["P06"].machining
    );
    assert_eq!(hw(&r, HardwareKind::Hinge).0, 12);
    assert_eq!(hw(&r, HardwareKind::ShelfSupport).0, 32);
    let rail = r
        .hardware
        .iter()
        .find(|h| h.kind == HardwareKind::HangingRail)
        .unwrap();
    assert_eq!(rail.spec, "576 mm with 2 end sockets");
    assert_eq!(rail.cost, 8_640); // 0.576 m x Rs 150
                                  // No shelf in the rail bay (left of the first partition).
    let first_partition_x = r
        .boxes
        .iter()
        .find(|b| b.role == PanelRole::Partition)
        .unwrap()
        .x;
    assert!(r
        .boxes
        .iter()
        .filter(|b| b.role == PanelRole::Shelf)
        .all(|b| b.x > first_partition_x));
    assert_no_overlaps(&r);
}

#[test]
fn drawer_over_doors() {
    let r = build_cabinet(&drawer_base()).unwrap();
    let p = by_id(&r);
    // Carcass 720: 150 drawer front + gaps leave 564 mm doors.
    assert_eq!(size(&p["P06"]), "564x297");
    assert_eq!(size(&p["P09"]), "597x150");
    // 540 mm clear depth -> 500 mm runner; box 564 - 2 x 12.5 = 539 wide, 150 - 40 - 8 = 102 high.
    assert_eq!(size(&p["P10"]), "500x102");
    assert_eq!(p["P10"].qty, 2);
    assert_eq!(size(&p["P11"]), "503x102");
    assert_eq!(size(&p["P12"]), "500x539");
    assert_eq!(p["P12"].material_id, "ply-8");
    assert_eq!(
        hw(&r, HardwareKind::DrawerRunner),
        (1, "500 mm side-mount".into())
    );
    assert_eq!(hw(&r, HardwareKind::Handle).0, 3);
    assert!(p["P01"]
        .machining
        .iter()
        .any(|m| m.starts_with("Drawer runners 500 mm")));
    assert_no_overlaps(&r);
}

#[test]
fn full_drawer_stack_shares_the_height() {
    let mut c = cabinet();
    c.door_count = 0.0;
    c.shelf_count = 0.0;
    c.drawer_count = 4.0;
    let r = build_cabinet(&c).unwrap();
    let p = by_id(&r);
    assert_eq!(size(&p["P09"]), "597x177"); // (720 - 4 x 3) / 4
    assert_eq!(p["P09"].qty, 4);
    assert_eq!(p["P10"].qty, 8);
    assert!(!p.contains_key("P06"));
    assert_no_overlaps(&r);
}

#[test]
fn rejects_impossible_furniture() {
    let field_errors = |c: CabinetConfig| -> Vec<String> {
        build_cabinet(&c)
            .unwrap_err()
            .into_iter()
            .map(|e| e.field)
            .collect()
    };
    let cases: Vec<(&str, CabinetConfig, &str)> = vec![
        (
            "drawers with partitions",
            {
                let mut c = drawer_base();
                c.partition_count = 1.0;
                c
            },
            "drawerCount",
        ),
        (
            "rail with shelves, no partition",
            {
                let mut c = cabinet();
                c.hanging_rail = true;
                c
            },
            "hangingRail",
        ),
        (
            "rail with drawers",
            {
                let mut c = drawer_base();
                c.hanging_rail = true;
                c.shelf_count = 0.0;
                c
            },
            "hangingRail",
        ),
        (
            "shelves in a drawer stack",
            {
                let mut c = cabinet();
                c.door_count = 0.0;
                c.drawer_count = 3.0;
                c
            },
            "shelfCount",
        ),
        (
            "too many drawers",
            {
                let mut c = cabinet();
                c.door_count = 0.0;
                c.shelf_count = 0.0;
                c.height_mm = 500.0;
                c.toe_kick_height_mm = 0.0;
                c.drawer_count = 6.0;
                c
            },
            "drawerCount",
        ),
        (
            "drawers squeeze the doors",
            {
                let mut c = drawer_base();
                c.drawer_count = 4.0;
                c
            },
            "drawerFrontHeightMm",
        ),
        (
            "too shallow for runners",
            {
                let mut c = drawer_base();
                c.depth_mm = 250.0;
                c.shelf_count = 0.0;
                c.toe_kick_setback_mm = 0.0;
                c
            },
            "depthMm",
        ),
        (
            "sagging shelf",
            {
                let mut c = cabinet();
                c.width_mm = 1500.0;
                c.door_count = 3.0;
                c
            },
            "shelfCount",
        ),
        (
            "narrow bays",
            {
                let mut c = cabinet();
                c.partition_count = 4.0;
                c
            },
            "partitionCount",
        ),
        (
            "fractional drawers",
            {
                let mut c = cabinet();
                c.drawer_count = 1.5;
                c
            },
            "drawerCount",
        ),
        (
            "negative hinge price",
            {
                let mut c = cabinet();
                c.hardware.hinge = -1.0;
                c
            },
            "hardware.hinge",
        ),
    ];
    for (name, c, field) in cases {
        let errs = field_errors(c);
        assert!(errs.contains(&field.to_string()), "{name}: {errs:?}");
    }
}

fn project(extra: Vec<CabinetConfig>) -> PlanInput {
    PlanInput {
        contract_version: CONTRACT_VERSION,
        cabinet: cabinet(),
        nest: nest_cfg(),
        extra_cabinets: extra,
        layout: None,
    }
}

#[test]
fn multi_cabinet_project_nests_together() {
    let single_a = plan(&project(vec![])).unwrap();
    let single_b = plan(&PlanInput {
        cabinet: wall_unit(),
        ..project(vec![])
    })
    .unwrap();
    let both = plan(&project(vec![wall_unit()])).unwrap();

    assert!(both
        .cabinet
        .panels
        .iter()
        .all(|p| p.id.starts_with("C1-") || p.id.starts_with("C2-")));
    assert_eq!(
        both.cabinet.panels.len(),
        single_a.cabinet.panels.len() + single_b.cabinet.panels.len()
    );
    assert_eq!(
        both.cabinet.edge_band_length,
        single_a.cabinet.edge_band_length + single_b.cabinet.edge_band_length
    );
    assert_eq!(
        both.bom.edge_band_cost,
        single_a.bom.edge_band_cost + single_b.bom.edge_band_cost
    );
    // Shared sheets never need more than cutting each cabinet on its own.
    assert!(both.nest.sheets.len() <= single_a.nest.sheets.len() + single_b.nest.sheets.len());
    // Hinges from both cabinets merge into one line.
    let hinges: Vec<&HardwareLine> = both
        .bom
        .hardware
        .iter()
        .filter(|h| h.kind == HardwareKind::Hinge)
        .collect();
    assert_eq!(hinges.len(), 1);
    assert_eq!(hinges[0].qty, 8);
    assert_eq!(
        both.bom.grand_total,
        both.bom.total_cost + both.bom.hardware_cost
    );
    // The second cabinet stands to the right of the first in 3D.
    let min_x_c2 = both
        .cabinet
        .boxes
        .iter()
        .filter(|b| b.panel_id.starts_with("C2-"))
        .map(|b| b.x)
        .min()
        .unwrap();
    assert!(min_x_c2 >= mm(600.0 + 100.0));
    // Every placed part refers to a panel in the combined list.
    for s in &both.nest.sheets {
        for pl in &s.placements {
            assert!(
                both.cabinet.panels.iter().any(|p| p.id == pl.panel_id),
                "{}",
                pl.panel_id
            );
        }
    }
    assert_eq!(
        plan(&project(vec![wall_unit()])).unwrap(),
        both,
        "deterministic"
    );
}

#[test]
fn multi_cabinet_errors_name_the_cabinet() {
    let mut bad = wall_unit();
    bad.width_mm = 100.0;
    let errs = plan(&project(vec![bad])).unwrap_err();
    let e = errs
        .iter()
        .find(|e| e.field == "cabinets.1.widthMm")
        .expect("prefixed field");
    assert!(
        e.message.starts_with("Cabinet 2 (Wall 800): "),
        "{}",
        e.message
    );
}

#[test]
fn conflicting_material_copies_are_rejected() {
    let mut other = wall_unit();
    other.carcass_material.price_per_sheet = 9999.0;
    let errs = plan(&project(vec![other])).unwrap_err();
    assert_eq!(errs[0].field, "material");
}

#[test]
fn project_size_is_capped() {
    let errs = plan(&project(vec![wall_unit(); 50])).unwrap_err();
    assert_eq!(errs[0].field, "extraCabinets");
}
