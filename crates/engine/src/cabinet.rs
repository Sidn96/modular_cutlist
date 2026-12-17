//! Parametric carcass cabinet → manufacturing panels.
//!
//! Construction: sides run full carcass height; top and bottom sit between the
//! sides; the carcass stands on a separate plinth (toe kick) board.

use crate::error::{EngineResult, ValidationError};
use crate::types::*;
use crate::units::{div_round, fmt_mm, mm, Len};

/// Total play between the back panel and the bottoms of its grooves (both directions).
pub const BACK_GROOVE_CLEARANCE_MM: f64 = 1.0;
/// Smallest clear opening allowed between shelves.
pub const MIN_SHELF_OPENING_MM: f64 = 80.0;
pub const MIN_DOOR_WIDTH_MM: f64 = 100.0;
pub const MAX_DOOR_WIDTH_MM: f64 = 650.0;

fn limits(c: &CabinetConfig) -> [(&'static str, f64, f64, f64); 15] {
    [
        ("widthMm", c.width_mm, 150.0, 1200.0),
        ("heightMm", c.height_mm, 300.0, 2400.0),
        ("depthMm", c.depth_mm, 150.0, 800.0),
        ("toeKickHeightMm", c.toe_kick_height_mm, 0.0, 200.0),
        ("toeKickSetbackMm", c.toe_kick_setback_mm, 0.0, 150.0),
        ("grooveDepthMm", c.groove_depth_mm, 0.0, 20.0),
        ("backSetbackMm", c.back_setback_mm, 0.0, 50.0),
        ("shelfCount", c.shelf_count, 0.0, 10.0),
        ("shelfFrontSetbackMm", c.shelf_front_setback_mm, 0.0, 100.0),
        ("shelfClearanceMm", c.shelf_clearance_mm, 0.0, 5.0),
        ("doorCount", c.door_count, 0.0, 2.0),
        ("doorGapMm", c.door_gap_mm, 0.0, 10.0),
        ("edgeBandThicknessMm", c.edge_band_thickness_mm, 0.0, 3.0),
        ("edgeBandAllowanceMm", c.edge_band_allowance_mm, 0.0, 200.0),
        (
            "edgeBandPricePerMeter",
            c.edge_band_price_per_meter,
            0.0,
            10_000.0,
        ),
    ]
}

/// Clear depth in front of the back panel, in mm.
fn inner_depth_mm(c: &CabinetConfig) -> f64 {
    let bt = c.back_material.thickness_mm;
    match c.back_type {
        BackType::Grooved => c.depth_mm - c.back_setback_mm - bt,
        BackType::Overlay => c.depth_mm - bt,
    }
}

pub fn validate_material(field: &str, m: &SheetMaterial) -> Vec<ValidationError> {
    let ok = |v: f64| v.is_finite() && v > 0.0;
    let mut errors = Vec::new();
    if !ok(m.thickness_mm) || !ok(m.sheet_length_mm) || !ok(m.sheet_width_mm) {
        errors.push(ValidationError::new(
            field,
            "Material needs a positive thickness and sheet size.",
        ));
    }
    if !m.price_per_sheet.is_finite() || m.price_per_sheet < 0.0 {
        errors.push(ValidationError::new(
            field,
            "Material price must be zero or more.",
        ));
    }
    errors
}

pub fn validate_cabinet(c: &CabinetConfig) -> Vec<ValidationError> {
    let mut errors = Vec::new();
    let mut add = |field: &str, message: String| errors.push(ValidationError::new(field, message));

    for (field, v, min, max) in limits(c) {
        if !v.is_finite() {
            add(field, "Enter a number.".into());
        } else if v < min || v > max {
            add(field, format!("Must be between {min} and {max}."));
        }
    }
    if c.shelf_count.is_finite() && c.shelf_count.fract() != 0.0 {
        add("shelfCount", "Must be a whole number.".into());
    }
    if c.door_count.is_finite() && c.door_count.fract() != 0.0 {
        add("doorCount", "Choose 0, 1 or 2 doors.".into());
    }
    errors.extend(validate_material("carcassMaterial", &c.carcass_material));
    errors.extend(validate_material("backMaterial", &c.back_material));
    if !errors.is_empty() {
        return errors;
    }

    let mut add = |field: &str, message: String| errors.push(ValidationError::new(field, message));
    let t = c.carcass_material.thickness_mm;
    let bt = c.back_material.thickness_mm;
    let carcass_height = c.height_mm - c.toe_kick_height_mm;

    if c.width_mm < 2.0 * t + 100.0 {
        add(
            "widthMm",
            format!(
                "Too narrow for {t} mm sides: needs at least {} mm.",
                2.0 * t + 100.0
            ),
        );
    }
    if carcass_height < 2.0 * t + 100.0 {
        add(
            "heightMm",
            "Height minus toe kick leaves no usable interior.".into(),
        );
    }

    match c.back_type {
        BackType::Grooved => {
            if c.groove_depth_mm <= 0.0 {
                add(
                    "grooveDepthMm",
                    "A grooved back needs a groove depth above 0.".into(),
                );
            }
            if c.groove_depth_mm >= t {
                add(
                    "grooveDepthMm",
                    format!("Groove must be shallower than the {t} mm board."),
                );
            }
            if c.back_setback_mm + bt + 100.0 > c.depth_mm {
                add(
                    "backSetbackMm",
                    "Back setback leaves no usable depth.".into(),
                );
            }
        }
        BackType::Overlay => {
            if bt + 100.0 > c.depth_mm {
                add(
                    "depthMm",
                    "Cabinet is too shallow for an overlay back.".into(),
                );
            }
        }
    }

    if c.toe_kick_height_mm > 0.0 && c.toe_kick_setback_mm + t > c.depth_mm - 100.0 {
        add(
            "toeKickSetbackMm",
            "Toe kick setback is too deep for this cabinet.".into(),
        );
    }

    let n = c.shelf_count;
    let interior = carcass_height - 2.0 * t;
    let opening = (interior - n * t) / (n + 1.0);
    if n > 0.0 && opening < MIN_SHELF_OPENING_MM {
        add(
            "shelfCount",
            format!("Too many shelves: openings would be {opening:.1} mm (minimum {MIN_SHELF_OPENING_MM})."),
        );
    }
    if n > 0.0 && c.shelf_front_setback_mm + 100.0 > inner_depth_mm(c) {
        add(
            "shelfFrontSetbackMm",
            "Shelf front setback leaves a shelf under 100 mm deep.".into(),
        );
    }

    if c.door_count > 0.0 {
        let door_width = (c.width_mm - c.door_gap_mm * c.door_count) / c.door_count;
        if door_width < MIN_DOOR_WIDTH_MM {
            add(
                "doorCount",
                format!("Doors would be {door_width:.1} mm wide (minimum {MIN_DOOR_WIDTH_MM})."),
            );
        }
        if door_width > MAX_DOOR_WIDTH_MM {
            add(
                "doorCount",
                format!("Doors would be {door_width:.1} mm wide (maximum {MAX_DOOR_WIDTH_MM}): use 2 doors."),
            );
        }
    }
    errors
}

struct PanelSpec {
    id: &'static str,
    name: &'static str,
    role: PanelRole,
    qty: i64,
    material_id: String,
    thickness: Len,
    length: Len,
    width: Len,
    grain: Grain,
    edges: Vec<Edge>,
    machining: Vec<String>,
}

fn make_panel(s: PanelSpec, band: Len, deduct: bool) -> Panel {
    let length_bands = s.edges.iter().filter(|e| !e.is_long()).count() as i64;
    let width_bands = s.edges.iter().filter(|e| e.is_long()).count() as i64;
    let k = if deduct { band } else { 0 };
    Panel {
        id: s.id.into(),
        name: s.name.into(),
        role: s.role,
        qty: s.qty,
        material_id: s.material_id,
        thickness: s.thickness,
        finished_length: s.length,
        finished_width: s.width,
        cut_length: s.length - k * length_bands,
        cut_width: s.width - k * width_bands,
        grain: s.grain,
        edges: s.edges,
        machining: s.machining,
    }
}

pub fn build_cabinet(c: &CabinetConfig) -> EngineResult<CabinetResult> {
    let errors = validate_cabinet(c);
    if !errors.is_empty() {
        return Err(errors);
    }

    let w = mm(c.width_mm);
    let h = mm(c.height_mm);
    let d = mm(c.depth_mm);
    let t = mm(c.carcass_material.thickness_mm);
    let bt = mm(c.back_material.thickness_mm);
    let toe = mm(c.toe_kick_height_mm);
    let g = mm(c.groove_depth_mm);
    let s = mm(c.back_setback_mm);
    let band = mm(c.edge_band_thickness_mm);
    let hc = h - toe;
    let grooved = c.back_type == BackType::Grooved;
    let carcass_id = c.carcass_material.id.clone();
    let back_id = c.back_material.id.clone();

    // With an overlay back the carcass parts are shortened by the back thickness.
    let carcass_depth = if grooved { d } else { d - bt };
    let z_carcass_back = if grooved { 0 } else { bt };
    let inner_w = w - 2 * t;

    let groove_note = if grooved {
        vec![format!(
            "Groove {} wide x {} deep, {} from rear edge",
            fmt_mm(bt + 5),
            fmt_mm(g),
            fmt_mm(s)
        )]
    } else {
        vec![]
    };

    let mut specs: Vec<PanelSpec> = Vec::new();
    let mut boxes: Vec<AssemblyBox> = Vec::new();
    let mut place = |panel_id: &str, role: PanelRole, xyz: [Len; 3], size: [Len; 3]| {
        boxes.push(AssemblyBox {
            panel_id: panel_id.into(),
            role,
            x: xyz[0],
            y: xyz[1],
            z: xyz[2],
            sx: size[0],
            sy: size[1],
            sz: size[2],
        })
    };

    specs.push(PanelSpec {
        id: "P01",
        name: "Side",
        role: PanelRole::Side,
        qty: 2,
        material_id: carcass_id.clone(),
        thickness: t,
        length: hc,
        width: carcass_depth,
        grain: Grain::Length,
        edges: vec![Edge::L1],
        machining: groove_note.clone(),
    });
    place(
        "P01",
        PanelRole::Side,
        [0, toe, z_carcass_back],
        [t, hc, carcass_depth],
    );
    place(
        "P01",
        PanelRole::Side,
        [w - t, toe, z_carcass_back],
        [t, hc, carcass_depth],
    );

    specs.push(PanelSpec {
        id: "P02",
        name: "Top",
        role: PanelRole::Top,
        qty: 1,
        material_id: carcass_id.clone(),
        thickness: t,
        length: inner_w,
        width: carcass_depth,
        grain: Grain::Length,
        edges: vec![Edge::L1],
        machining: groove_note.clone(),
    });
    place(
        "P02",
        PanelRole::Top,
        [t, h - t, z_carcass_back],
        [inner_w, t, carcass_depth],
    );
    specs.push(PanelSpec {
        id: "P03",
        name: "Bottom",
        role: PanelRole::Bottom,
        qty: 1,
        material_id: carcass_id.clone(),
        thickness: t,
        length: inner_w,
        width: carcass_depth,
        grain: Grain::Length,
        edges: vec![Edge::L1],
        machining: groove_note,
    });
    place(
        "P03",
        PanelRole::Bottom,
        [t, toe, z_carcass_back],
        [inner_w, t, carcass_depth],
    );

    if grooved {
        let clr = mm(BACK_GROOVE_CLEARANCE_MM);
        let back_w = inner_w + 2 * g - clr;
        let back_h = hc - 2 * t + 2 * g - clr;
        specs.push(PanelSpec {
            id: "P04",
            name: "Back (grooved)",
            role: PanelRole::Back,
            qty: 1,
            material_id: back_id,
            thickness: bt,
            length: back_h,
            width: back_w,
            grain: Grain::None,
            edges: vec![],
            machining: vec![],
        });
        let half = div_round(clr, 2);
        place(
            "P04",
            PanelRole::Back,
            [t - g + half, toe + t - g + half, s],
            [back_w, back_h, bt],
        );
    } else {
        specs.push(PanelSpec {
            id: "P04",
            name: "Back (overlay)",
            role: PanelRole::Back,
            qty: 1,
            material_id: back_id,
            thickness: bt,
            length: hc,
            width: w,
            grain: Grain::None,
            edges: vec![],
            machining: vec!["Fix to rear edges of carcass".into()],
        });
        place("P04", PanelRole::Back, [0, toe, 0], [w, hc, bt]);
    }

    let n = c.shelf_count as i64;
    if n > 0 {
        let clearance = mm(c.shelf_clearance_mm);
        let shelf_len = inner_w - clearance;
        let z_shelf_back = if grooved { s + bt } else { bt };
        let shelf_depth = d - mm(c.shelf_front_setback_mm) - z_shelf_back;
        specs.push(PanelSpec {
            id: "P05",
            name: "Shelf",
            role: PanelRole::Shelf,
            qty: n,
            material_id: carcass_id.clone(),
            thickness: t,
            length: shelf_len,
            width: shelf_depth,
            grain: Grain::Length,
            edges: vec![Edge::L1],
            machining: vec![],
        });
        let interior = hc - 2 * t;
        for i in 1..=n {
            // Distribute the clear height exactly across n + 1 openings.
            let y = toe + t + div_round(i * (interior - n * t), n + 1) + (i - 1) * t;
            place(
                "P05",
                PanelRole::Shelf,
                [t + div_round(clearance, 2), y, z_shelf_back],
                [shelf_len, t, shelf_depth],
            );
        }
    }

    let doors = c.door_count as i64;
    if doors > 0 {
        let gap = mm(c.door_gap_mm);
        let door_w = div_round(w - gap * doors, doors);
        let door_h = hc - gap;
        specs.push(PanelSpec {
            id: "P06",
            name: "Door",
            role: PanelRole::Door,
            qty: doors,
            material_id: carcass_id.clone(),
            thickness: t,
            length: door_h,
            width: door_w,
            grain: Grain::Length,
            edges: vec![Edge::L1, Edge::L2, Edge::W1, Edge::W2],
            machining: vec!["Hinge cups: per hardware rules (not yet configured)".into()],
        });
        for i in 0..doors {
            place(
                "P06",
                PanelRole::Door,
                [
                    div_round(gap, 2) + i * (door_w + gap),
                    toe + div_round(gap, 2),
                    d,
                ],
                [door_w, door_h, t],
            );
        }
    }

    if toe > 0 {
        specs.push(PanelSpec {
            id: "P07",
            name: "Plinth",
            role: PanelRole::Plinth,
            qty: 1,
            material_id: carcass_id,
            thickness: t,
            length: w,
            width: toe,
            grain: Grain::Length,
            edges: vec![],
            machining: vec![],
        });
        place(
            "P07",
            PanelRole::Plinth,
            [0, 0, d - mm(c.toe_kick_setback_mm) - t],
            [w, toe, t],
        );
    }

    let panels: Vec<Panel> = specs
        .into_iter()
        .map(|p| make_panel(p, band, c.edge_band_deduct_from_cut))
        .collect();

    let allowance = mm(c.edge_band_allowance_mm);
    let edge_band_length = if band > 0 {
        panels
            .iter()
            .map(|p| {
                let per_panel: Len = p
                    .edges
                    .iter()
                    .map(|e| if e.is_long() { p.finished_length } else { p.finished_width } + allowance)
                    .sum();
                per_panel * p.qty
            })
            .sum()
    } else {
        0
    };

    Ok(CabinetResult {
        engine_version: ENGINE_VERSION.into(),
        panels,
        boxes,
        edge_band_length,
    })
}
