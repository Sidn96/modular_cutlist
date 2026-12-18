#![allow(dead_code)]
use panelura_engine::types::*;
use panelura_engine::units::mm;

pub fn material(
    id: &str,
    name: &str,
    t: f64,
    l: f64,
    w: f64,
    grain: bool,
    price: f64,
) -> SheetMaterial {
    SheetMaterial {
        id: id.into(),
        name: name.into(),
        thickness_mm: t,
        sheet_length_mm: l,
        sheet_width_mm: w,
        has_grain: grain,
        price_per_sheet: price,
    }
}

pub fn ply18() -> SheetMaterial {
    material(
        "ply-18",
        "18 mm BWP plywood",
        18.0,
        2440.0,
        1220.0,
        true,
        3200.0,
    )
}
pub fn mdf18() -> SheetMaterial {
    material("mdf-18", "18 mm MDF", 18.0, 2440.0, 1220.0, false, 2200.0)
}
pub fn plb16() -> SheetMaterial {
    material(
        "plb-16",
        "16 mm pre-lam particle board",
        16.0,
        2440.0,
        1830.0,
        true,
        2600.0,
    )
}
pub fn ply8() -> SheetMaterial {
    material("ply-8", "8 mm plywood", 8.0, 2440.0, 1220.0, false, 1100.0)
}
pub fn materials() -> Vec<SheetMaterial> {
    vec![ply18(), mdf18(), plb16(), ply8()]
}

/// Reference: 600 x 870 x 560 base cabinet, 18 mm ply, 8 mm grooved back, 1 mm band deducted.
pub fn cabinet() -> CabinetConfig {
    CabinetConfig {
        name: "Base cabinet 600".into(),
        width_mm: 600.0,
        height_mm: 870.0,
        depth_mm: 560.0,
        toe_kick_height_mm: 150.0,
        toe_kick_setback_mm: 50.0,
        back_type: BackType::Grooved,
        groove_depth_mm: 8.0,
        back_setback_mm: 12.0,
        shelf_count: 1.0,
        shelf_front_setback_mm: 20.0,
        shelf_clearance_mm: 2.0,
        door_count: 2.0,
        door_gap_mm: 3.0,
        edge_band_thickness_mm: 1.0,
        edge_band_deduct_from_cut: true,
        edge_band_allowance_mm: 50.0,
        edge_band_price_per_meter: 12.0,
        carcass_material: ply18(),
        back_material: ply8(),
        partition_count: 0.0,
        hanging_rail: false,
        drawer_count: 0.0,
        drawer_front_height_mm: 150.0,
        drawer_side_clearance_mm: 12.5,
        hardware: HardwarePrices::default(),
        finish: Finish::default(),
        blind_width_mm: 0.0,
        blind_side: BlindSide::Left,
    }
}

pub fn nest_cfg() -> NestConfig {
    NestConfig {
        kerf_mm: 4.0,
        trim_mm: 10.0,
        min_offcut_length_mm: 300.0,
        min_offcut_width_mm: 100.0,
        level: NestLevel::Advanced,
        stock_offcuts: vec![],
    }
}

pub fn panel(id: &str, l: f64, w: f64, qty: i64, grain: Grain, material_id: &str) -> Panel {
    Panel {
        id: id.into(),
        name: id.into(),
        role: PanelRole::Shelf,
        qty,
        material_id: material_id.into(),
        thickness: mm(18.0),
        finished_length: mm(l),
        finished_width: mm(w),
        cut_length: mm(l),
        cut_width: mm(w),
        grain,
        edges: vec![],
        machining: vec![],
    }
}
