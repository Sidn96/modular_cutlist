//! Laminate finish, blind corner units, stock offcuts and room layouts.

mod common;
use common::*;
use panelura_engine::plan;
use panelura_engine::types::*;
use panelura_engine::units::mm;

fn laminate(id: &str, t: f64, price: f64) -> SheetMaterial {
    material(id, id, t, 2440.0, 1220.0, false, price)
}

fn input(cabinet: CabinetConfig, extra: Vec<CabinetConfig>) -> PlanInput {
    PlanInput {
        contract_version: CONTRACT_VERSION,
        cabinet,
        nest: nest_cfg(),
        extra_cabinets: extra,
        layout: None,
    }
}

fn qty(out: &PlanOutput, id: &str) -> i64 {
    out.cabinet
        .panels
        .iter()
        .find(|p| p.id == id)
        .unwrap_or_else(|| panic!("{id} missing"))
        .qty
}

#[test]
fn laminate_covers_each_face_once() {
    let mut c = cabinet();
    c.finish = Finish {
        exterior: Some(laminate("lam-1", 1.0, 1500.0)),
        interior: Some(laminate("liner-08", 0.8, 700.0)),
        exposed_sides: ExposedSides::Left,
        overhang_mm: 5.0,
    };
    let out = plan(&input(c.clone(), vec![])).unwrap();
    // One exposed side: 1 outer face, 3 inner faces across the 2 sides.
    assert_eq!(qty(&out, "L-P01-E"), 1);
    assert_eq!(qty(&out, "L-P01-I"), 3);
    // Doors: one outer and one inner face each.
    let doors = qty(&out, "P06");
    assert_eq!(qty(&out, "L-P06-E"), doors);
    assert_eq!(qty(&out, "L-P06-I"), doors);
    // Laminate pieces are 5 mm larger on every edge than the finished board.
    let side = out.cabinet.panels.iter().find(|p| p.id == "P01").unwrap();
    let lam = out
        .cabinet
        .panels
        .iter()
        .find(|p| p.id == "L-P01-E")
        .unwrap();
    assert_eq!(lam.cut_length, side.finished_length + mm(10.0));
    assert_eq!(lam.cut_width, side.finished_width + mm(10.0));
    assert!(lam.edges.is_empty());
    // Backs and drawer boxes stay bare; laminates are nested and priced.
    assert!(!out.cabinet.panels.iter().any(|p| p.id.starts_with("L-P04")));
    assert!(out
        .bom
        .materials
        .iter()
        .any(|m| m.material_id == "lam-1" && m.sheets >= 1));
    assert!(out
        .bom
        .materials
        .iter()
        .any(|m| m.material_id == "liner-08" && m.sheets >= 1));
    // No laminate = the same plan as before.
    c.finish = Finish::default();
    let bare = plan(&input(c, vec![])).unwrap();
    assert!(!bare
        .cabinet
        .panels
        .iter()
        .any(|p| p.role == PanelRole::Laminate));
}

#[test]
fn board_is_refused_as_laminate() {
    let mut c = cabinet();
    c.finish.exterior = Some(ply18());
    let errs = plan(&input(c, vec![])).unwrap_err();
    assert!(
        errs.iter().any(|e| e.field == "finish.exterior"),
        "{errs:?}"
    );
}

#[test]
fn blind_corner_unit_has_fixed_panel_and_narrower_doors() {
    let mut c = cabinet();
    c.width_mm = 1000.0;
    c.door_count = 1.0;
    c.blind_width_mm = 450.0;
    let out = plan(&input(c.clone(), vec![])).unwrap();
    let blind = out.cabinet.panels.iter().find(|p| p.id == "P13").unwrap();
    let door = out.cabinet.panels.iter().find(|p| p.id == "P06").unwrap();
    assert_eq!(blind.role, PanelRole::BlindPanel);
    assert_eq!(blind.finished_width, mm(450.0 - c.door_gap_mm));
    assert_eq!(door.finished_width, mm(1000.0 - 450.0 - c.door_gap_mm));
    // Door sits to the right of the blind panel and they do not overlap.
    let bb = out
        .cabinet
        .boxes
        .iter()
        .find(|b| b.panel_id == "P13")
        .unwrap();
    let db = out
        .cabinet
        .boxes
        .iter()
        .find(|b| b.panel_id == "P06")
        .unwrap();
    assert!(bb.x + bb.sx <= db.x);

    c.drawer_count = 1.0;
    let errs = plan(&input(c, vec![])).unwrap_err();
    assert!(errs.iter().any(|e| e.field == "blindWidthMm"), "{errs:?}");
}

#[test]
fn stock_offcuts_are_used_when_they_save_sheets() {
    let ply = |o: &PlanOutput| {
        o.bom
            .materials
            .iter()
            .find(|m| m.material_id == "ply-18")
            .unwrap()
            .clone()
    };
    let offcut = |l: f64, w: f64| StockOffcut {
        id: "oc-1".into(),
        material_id: "ply-18".into(),
        length_mm: l,
        width_mm: w,
    };
    // The 600 wide fixture needs a second ply sheet just for the plinth.
    let base = plan(&input(cabinet(), vec![])).unwrap();
    assert_eq!(ply(&base).sheets, 2);
    let mut inp = input(cabinet(), vec![]);
    inp.nest.stock_offcuts = vec![offcut(610.0, 160.0)];
    let out = plan(&inp).unwrap();
    let used = out
        .nest
        .sheets
        .iter()
        .find(|s| s.offcut_id.is_some())
        .expect("plinth is cut from the offcut");
    assert_eq!(used.offcut_id.as_deref(), Some("oc-1"));
    assert_eq!(used.trim, 0);
    assert_eq!(used.placements.len(), 1);
    assert_eq!(used.placements[0].key, "P07");
    assert_eq!(ply(&out).offcuts_used, 1);
    assert_eq!(ply(&out).sheets, 1);
    assert_eq!(ply(&out).sheets_saved, 1);
    // Saving = new sheets avoided x sheet price (Rs 3200).
    assert_eq!(ply(&out).offcut_value, 320_000);
    assert_eq!(out.bom.offcut_value, 320_000);
    assert_eq!(ply(&out).cost, ply(&base).cost - 320_000);

    // A 450 wide cabinet fits on one sheet: the plinth would fit the offcut, but
    // using it saves nothing, so it stays in stock.
    let mut narrow = cabinet();
    narrow.width_mm = 450.0;
    narrow.door_count = 1.0;
    let mut inp2 = input(narrow, vec![]);
    inp2.nest.stock_offcuts = vec![offcut(460.0, 160.0)];
    let small = plan(&inp2).unwrap();
    assert!(small.nest.sheets.iter().all(|s| s.offcut_id.is_none()));
    assert_eq!(ply(&small).sheets, 1);
    assert_eq!(small.bom.offcut_value, 0);

    // An offcut of another material is ignored.
    inp.nest.stock_offcuts[0].material_id = "mdf-18".into();
    assert!(plan(&inp)
        .unwrap()
        .nest
        .sheets
        .iter()
        .all(|s| s.offcut_id.is_none()));
}

fn kitchen() -> PlanInput {
    let mut corner = cabinet();
    corner.name = "Blind corner".into();
    corner.width_mm = 1000.0;
    corner.door_count = 1.0;
    corner.blind_width_mm = 450.0;
    let mut wall_unit = cabinet();
    wall_unit.name = "Wall unit".into();
    wall_unit.height_mm = 720.0;
    wall_unit.depth_mm = 350.0;
    wall_unit.toe_kick_height_mm = 0.0;
    let mut inp = input(corner, vec![cabinet(), cabinet(), cabinet(), wall_unit]);
    inp.layout = Some(RoomLayout {
        walls: vec![
            Wall {
                name: "Back wall".into(),
                side: WallSide::Back,
                length_mm: 2300.0,
                height_mm: 2700.0,
                openings: vec![],
            },
            Wall {
                name: "Left wall".into(),
                side: WallSide::Left,
                length_mm: 1800.0,
                height_mm: 2700.0,
                openings: vec![],
            },
        ],
        placements: vec![
            CabinetPlacement {
                wall: 0,
                elevation_mm: 0.0,
            },
            CabinetPlacement {
                wall: 0,
                elevation_mm: 0.0,
            },
            CabinetPlacement {
                wall: 0,
                elevation_mm: 0.0,
            },
            CabinetPlacement {
                wall: 1,
                elevation_mm: 0.0,
            },
            CabinetPlacement {
                wall: 0,
                elevation_mm: 1450.0,
            },
        ],
        max_filler_mm: 150.0,
        countertop_price_per_meter: 2000.0,
    });
    inp
}

#[test]
fn l_kitchen_runs_fillers_and_countertop() {
    let out = plan(&kitchen()).unwrap();
    let lay = out.layout.as_ref().unwrap();
    // Back base run: 1000 + 600 + 600 = 2200 of 2300 -> 100 mm filler.
    let back = lay.runs.iter().find(|r| r.wall == 0 && !r.upper).unwrap();
    assert_eq!(
        (back.used, back.filler, back.open),
        (mm(2200.0), mm(100.0), 0)
    );
    // Left run starts in front of the 560 mm deep back run: 1800 - 560 = 1240 free, 600 used, 640 open.
    let left = lay.runs.iter().find(|r| r.wall == 1).unwrap();
    assert_eq!(
        (left.start, left.available, left.used),
        (mm(560.0), mm(1240.0), mm(600.0))
    );
    assert_eq!((left.filler, left.open), (0, mm(640.0)));
    // Wall unit run: 600 of 2300 -> open, no filler.
    let upper = lay.runs.iter().find(|r| r.upper).unwrap();
    assert_eq!(upper.open, mm(1700.0));
    // Countertop over base runs only: 2200 + 100 filler + 600.
    assert_eq!(lay.countertop_length, mm(2900.0));
    assert_eq!(out.bom.countertop_length, mm(2900.0));
    assert_eq!(out.bom.countertop_cost, 580_000);
    assert_eq!(
        out.bom.grand_total,
        out.bom.total_cost + out.bom.hardware_cost + out.bom.countertop_cost
    );
    // One filler strip, cut and nested like any part.
    let filler = out
        .cabinet
        .panels
        .iter()
        .find(|p| p.role == PanelRole::Filler)
        .unwrap();
    assert_eq!(filler.finished_width, mm(100.0));
    assert!(out
        .nest
        .sheets
        .iter()
        .any(|s| s.placements.iter().any(|p| p.panel_id == filler.id)));
}

#[test]
fn layout_places_cabinets_without_collisions() {
    let out = plan(&kitchen()).unwrap();
    let side = |prefix: &str| -> (i64, i64, i64, i64) {
        let bs: Vec<_> = out
            .cabinet
            .boxes
            .iter()
            .filter(|b| {
                b.panel_id.starts_with(prefix)
                    && b.role != PanelRole::Door
                    && b.role != PanelRole::BlindPanel
            })
            .collect();
        (
            bs.iter().map(|b| b.x).min().unwrap(),
            bs.iter().map(|b| b.x + b.sx).max().unwrap(),
            bs.iter().map(|b| b.z).min().unwrap(),
            bs.iter().map(|b| b.z + b.sz).max().unwrap(),
        )
    };
    let c1 = side("C1-");
    let c4 = side("C4-");
    // Corner unit on the back wall from the left corner; the left-wall unit backs onto x = 0,
    // faces +x and starts in front of the back run.
    assert_eq!((c1.0, c1.2), (0, 0));
    assert_eq!(c4.0, 0);
    assert!(c4.2 >= mm(560.0));
    // Wall unit hangs at 1450 mm.
    let wall_unit_min_y = out
        .cabinet
        .boxes
        .iter()
        .filter(|b| b.panel_id.starts_with("C5-"))
        .map(|b| b.y)
        .min()
        .unwrap();
    assert_eq!(wall_unit_min_y, mm(1450.0));
}

#[test]
fn overfull_wall_is_an_error() {
    let mut inp = kitchen();
    inp.layout.as_mut().unwrap().walls[0].length_mm = 2000.0;
    let errs = plan(&inp).unwrap_err();
    assert!(
        errs.iter()
            .any(|e| e.field == "layout.walls.0.lengthMm" && e.message.contains("2200")),
        "{errs:?}"
    );
    let mut inp = kitchen();
    inp.layout.as_mut().unwrap().placements.pop();
    assert!(plan(&inp)
        .unwrap_err()
        .iter()
        .any(|e| e.field == "layout.placements"));
    let mut inp = kitchen();
    inp.layout.as_mut().unwrap().walls[0].side = WallSide::Right;
    assert!(plan(&inp)
        .unwrap_err()
        .iter()
        .any(|e| e.field == "layout.walls"));
}

#[test]
fn older_designs_without_new_fields_still_plan() {
    let mut json = serde_json::to_value(input(cabinet(), vec![])).unwrap();
    let c = json["cabinet"].as_object_mut().unwrap();
    for k in ["finish", "blindWidthMm", "blindSide"] {
        c.remove(k);
    }
    json.as_object_mut().unwrap().remove("layout");
    json["nest"].as_object_mut().unwrap().remove("stockOffcuts");
    let parsed: PlanInput = serde_json::from_value(json).unwrap();
    let out = plan(&parsed).unwrap();
    assert!(out.layout.is_none());
    assert_eq!(out.bom.countertop_cost, 0);
}
