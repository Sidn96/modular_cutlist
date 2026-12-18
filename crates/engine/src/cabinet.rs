//! Parametric carcass cabinet → manufacturing panels and hardware.
//!
//! Construction: sides run full carcass height; top and bottom sit between the
//! sides; partitions sit between top and bottom in front of the back; the
//! carcass stands on a separate plinth (toe kick) board. Doors and drawer
//! fronts are full overlay. Drawers sit at the top, doors below them.

use crate::error::{EngineResult, ValidationError};
use crate::types::*;
use crate::units::{div_round, fmt_mm, mm, rupees, Len};

/// Total play between the back panel and the bottoms of its grooves (both directions).
pub const BACK_GROOVE_CLEARANCE_MM: f64 = 1.0;
/// Smallest clear opening allowed between shelves.
pub const MIN_SHELF_OPENING_MM: f64 = 80.0;
pub const MIN_DOOR_WIDTH_MM: f64 = 100.0;
pub const MAX_DOOR_WIDTH_MM: f64 = 650.0;
pub const MIN_DOOR_HEIGHT_MM: f64 = 200.0;
/// Longest unsupported shelf: past this an 18 mm shelf visibly sags under load.
pub const MAX_SHELF_SPAN_MM: f64 = 1200.0;
pub const MIN_BAY_WIDTH_MM: f64 = 150.0;
/// Drawer box sits this far inside its front, top and bottom.
pub const DRAWER_FRONT_OVERHANG_MM: f64 = 20.0;
pub const MIN_DRAWER_BOX_HEIGHT_MM: f64 = 60.0;
/// Standard side-mount runner lengths; the longest that fits is used.
pub const RUNNER_LENGTHS_MM: [f64; 8] = [250.0, 300.0, 350.0, 400.0, 450.0, 500.0, 550.0, 600.0];
/// Space left behind the runner.
pub const RUNNER_REAR_CLEARANCE_MM: f64 = 10.0;
/// Hinge cup centres sit this far from the top and bottom of the door.
pub const HINGE_END_OFFSET_MM: f64 = 100.0;
/// Least distance between neighbouring hinge cup centres.
pub const HINGE_MIN_SPACING_MM: f64 = 100.0;
/// Least distance from a door end to a hinge cup centre.
pub const HINGE_MIN_END_OFFSET_MM: f64 = 50.0;
pub const HANGING_RAIL_DROP_MM: f64 = 60.0;
pub const SHELF_SUPPORTS_PER_SHELF: i64 = 4;
/// Sheet margin kept free when deciding whether a back fits in one piece
/// (covers sheet edge trim up to 25 mm a side).
pub const BACK_SPLIT_MARGIN_MM: f64 = 50.0;
/// Thicker than this is a board, not a laminate.
pub const MAX_LAMINATE_THICKNESS_MM: f64 = 3.0;
/// Narrowest useful blind panel on a blind corner unit.
pub const MIN_BLIND_WIDTH_MM: f64 = 100.0;

/// How many equal vertical strips a back of `w` x `h` needs to fit on `m`.
fn back_pieces(w: Len, h: Len, m: &SheetMaterial) -> i64 {
    let margin = mm(BACK_SPLIT_MARGIN_MM);
    let long = mm(m.sheet_length_mm.max(m.sheet_width_mm)) - margin;
    let short = mm(m.sheet_length_mm.min(m.sheet_width_mm)) - margin;
    // Backs have no grain, so a strip may lie either way on the sheet.
    let fits = |pw: Len| (pw <= long && h <= short) || (pw <= short && h <= long);
    (1..=8).find(|k| fits(div_round(w, *k))).unwrap_or(1)
}

fn limits(c: &CabinetConfig) -> Vec<(&'static str, f64, f64, f64)> {
    let hw = &c.hardware;
    vec![
        ("widthMm", c.width_mm, 150.0, 2400.0),
        ("heightMm", c.height_mm, 300.0, 2400.0),
        ("depthMm", c.depth_mm, 150.0, 800.0),
        ("toeKickHeightMm", c.toe_kick_height_mm, 0.0, 200.0),
        ("toeKickSetbackMm", c.toe_kick_setback_mm, 0.0, 150.0),
        ("grooveDepthMm", c.groove_depth_mm, 0.0, 20.0),
        ("backSetbackMm", c.back_setback_mm, 0.0, 50.0),
        ("shelfCount", c.shelf_count, 0.0, 10.0),
        ("shelfFrontSetbackMm", c.shelf_front_setback_mm, 0.0, 100.0),
        ("shelfClearanceMm", c.shelf_clearance_mm, 0.0, 5.0),
        ("doorCount", c.door_count, 0.0, 6.0),
        ("doorGapMm", c.door_gap_mm, 0.0, 10.0),
        ("edgeBandThicknessMm", c.edge_band_thickness_mm, 0.0, 3.0),
        ("edgeBandAllowanceMm", c.edge_band_allowance_mm, 0.0, 200.0),
        (
            "edgeBandPricePerMeter",
            c.edge_band_price_per_meter,
            0.0,
            10_000.0,
        ),
        ("partitionCount", c.partition_count, 0.0, 4.0),
        ("drawerCount", c.drawer_count, 0.0, 6.0),
        ("drawerFrontHeightMm", c.drawer_front_height_mm, 80.0, 600.0),
        (
            "drawerSideClearanceMm",
            c.drawer_side_clearance_mm,
            0.0,
            30.0,
        ),
        ("blindWidthMm", c.blind_width_mm, 0.0, 1200.0),
        ("finish.overhangMm", c.finish.overhang_mm, 0.0, 20.0),
        ("hardware.hinge", hw.hinge, 0.0, 100_000.0),
        (
            "hardware.drawerRunnerPair",
            hw.drawer_runner_pair,
            0.0,
            100_000.0,
        ),
        ("hardware.handle", hw.handle, 0.0, 100_000.0),
        ("hardware.shelfSupport", hw.shelf_support, 0.0, 100_000.0),
        (
            "hardware.hangingRailPerMeter",
            hw.hanging_rail_per_meter,
            0.0,
            100_000.0,
        ),
    ]
}

/// Distance from the rear of the cabinet to the front face of the back, in mm.
fn back_face_mm(c: &CabinetConfig) -> f64 {
    let bt = c.back_material.thickness_mm;
    match c.back_type {
        BackType::Grooved => c.back_setback_mm + bt,
        BackType::Overlay => bt,
    }
}

/// Clear depth in front of the back panel, in mm.
fn inner_depth_mm(c: &CabinetConfig) -> f64 {
    c.depth_mm - back_face_mm(c)
}

/// Longest standard runner that fits the clear depth.
fn runner_length_mm(c: &CabinetConfig) -> Option<f64> {
    let room = inner_depth_mm(c) - RUNNER_REAR_CLEARANCE_MM;
    RUNNER_LENGTHS_MM.iter().rev().copied().find(|&l| l <= room)
}

/// Hinges per door by door height (mm), following common hinge-maker charts.
pub fn hinges_per_door(door_height_mm: f64) -> i64 {
    match door_height_mm {
        h if h <= 900.0 => 2,
        h if h <= 1600.0 => 3,
        h if h <= 2000.0 => 4,
        _ => 5,
    }
}

/// Front heights in mm: (drawer front, door) for the layout in `c`.
fn front_heights_mm(c: &CabinetConfig) -> (f64, f64) {
    let hc = c.height_mm - c.toe_kick_height_mm;
    let gap = c.door_gap_mm;
    let n = c.drawer_count;
    if n == 0.0 {
        return (0.0, hc - gap);
    }
    if c.door_count == 0.0 {
        return ((hc - gap * n) / n, 0.0);
    }
    let fh = c.drawer_front_height_mm;
    (fh, hc - gap - n * (fh + gap))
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
    for (field, v) in [
        ("shelfCount", c.shelf_count),
        ("doorCount", c.door_count),
        ("partitionCount", c.partition_count),
        ("drawerCount", c.drawer_count),
    ] {
        if v.is_finite() && v.fract() != 0.0 {
            add(field, "Must be a whole number.".into());
        }
    }
    errors.extend(validate_material("carcassMaterial", &c.carcass_material));
    errors.extend(validate_material("backMaterial", &c.back_material));
    for (field, m) in [
        ("finish.exterior", &c.finish.exterior),
        ("finish.interior", &c.finish.interior),
    ] {
        if let Some(m) = m {
            errors.extend(validate_material(field, m));
            if m.thickness_mm.is_finite() && m.thickness_mm > MAX_LAMINATE_THICKNESS_MM {
                errors.push(ValidationError::new(
                    field,
                    format!("Laminate must be at most {MAX_LAMINATE_THICKNESS_MM} mm thick: pick a laminate, not a board."),
                ));
            }
        }
    }
    if !errors.is_empty() {
        return errors;
    }

    let mut add = |field: &str, message: String| errors.push(ValidationError::new(field, message));
    let t = c.carcass_material.thickness_mm;
    let bt = c.back_material.thickness_mm;
    let carcass_height = c.height_mm - c.toe_kick_height_mm;
    let inner_w = c.width_mm - 2.0 * t;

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

    // ---- Interior layout: partitions, rail, drawers
    let p = c.partition_count;
    let drawers = c.drawer_count;
    let bay_w = (inner_w - p * t) / (p + 1.0);
    if p > 0.0 && bay_w < MIN_BAY_WIDTH_MM {
        add(
            "partitionCount",
            format!("Bays would be {bay_w:.1} mm wide (minimum {MIN_BAY_WIDTH_MM})."),
        );
    }
    if drawers > 0.0 && p > 0.0 {
        add(
            "drawerCount",
            "Drawers need a cabinet without partitions.".into(),
        );
    }
    if c.hanging_rail && drawers > 0.0 {
        add(
            "hangingRail",
            "A hanging rail can't share a cabinet with drawers.".into(),
        );
    }
    if c.hanging_rail && p == 0.0 && c.shelf_count > 0.0 {
        add(
            "hangingRail",
            "The rail bay has no shelves: add a partition for the shelves, or set shelves to 0."
                .into(),
        );
    }
    if drawers > 0.0 && c.door_count == 0.0 && c.shelf_count > 0.0 {
        add(
            "shelfCount",
            "A full drawer stack has no room for shelves.".into(),
        );
    }

    let (front_h, door_h) = front_heights_mm(c);
    if drawers > 0.0 {
        let box_h = front_h - 2.0 * DRAWER_FRONT_OVERHANG_MM - bt;
        if box_h < MIN_DRAWER_BOX_HEIGHT_MM {
            let field = if c.door_count == 0.0 {
                "drawerCount"
            } else {
                "drawerFrontHeightMm"
            };
            add(
                field,
                format!(
                    "Drawer fronts would be {front_h:.1} mm high: a {MIN_DRAWER_BOX_HEIGHT_MM} mm drawer box needs {} mm.",
                    MIN_DRAWER_BOX_HEIGHT_MM + 2.0 * DRAWER_FRONT_OVERHANG_MM + bt
                ),
            );
        }
        if c.door_count > 0.0 && door_h < MIN_DOOR_HEIGHT_MM {
            add(
                "drawerFrontHeightMm",
                format!(
                    "Drawers leave doors only {door_h:.1} mm high (minimum {MIN_DOOR_HEIGHT_MM})."
                ),
            );
        }
        if runner_length_mm(c).is_none() {
            add(
                "depthMm",
                format!(
                    "Too shallow for drawers: {} mm runners need {} mm in front of the back.",
                    RUNNER_LENGTHS_MM[0],
                    RUNNER_LENGTHS_MM[0] + RUNNER_REAR_CLEARANCE_MM
                ),
            );
        }
        if inner_w - 2.0 * c.drawer_side_clearance_mm < 2.0 * t + 50.0 {
            add(
                "drawerSideClearanceMm",
                "Runner clearance leaves no room for the drawer box.".into(),
            );
        }
    } else if c.door_count > 0.0 && door_h < MIN_DOOR_HEIGHT_MM {
        // Without this, short doors got hinge cups printed below the bottom one
        // (span = door height - 2 x end offset went negative).
        add(
            "heightMm",
            format!(
                "Doors would be only {door_h:.1} mm high (minimum {MIN_DOOR_HEIGHT_MM}): make the cabinet taller or the toe kick lower."
            ),
        );
    }

    // ---- Shelves
    let n = c.shelf_count;
    let shelf_bays = p + 1.0 - if c.hanging_rail { 1.0 } else { 0.0 };
    if n > 0.0 && shelf_bays > 0.0 {
        let region = if drawers > 0.0 {
            door_h + c.door_gap_mm / 2.0 - t
        } else {
            carcass_height - 2.0 * t
        };
        let opening = (region - n * t) / (n + 1.0);
        if opening < MIN_SHELF_OPENING_MM {
            add(
                "shelfCount",
                format!("Too many shelves: openings would be {opening:.1} mm (minimum {MIN_SHELF_OPENING_MM})."),
            );
        }
        let span = bay_w - c.shelf_clearance_mm;
        if span > MAX_SHELF_SPAN_MM {
            add(
                "shelfCount",
                format!("Shelves would be {span:.1} mm long (maximum {MAX_SHELF_SPAN_MM}): add a partition."),
            );
        }
        if c.shelf_front_setback_mm + 100.0 > inner_depth_mm(c) {
            add(
                "shelfFrontSetbackMm",
                "Shelf front setback leaves a shelf under 100 mm deep.".into(),
            );
        }
    }

    // ---- Doors
    if c.blind_width_mm > 0.0 {
        if c.blind_width_mm < MIN_BLIND_WIDTH_MM {
            add(
                "blindWidthMm",
                format!("A blind panel must be at least {MIN_BLIND_WIDTH_MM} mm wide (or 0 for no blind panel)."),
            );
        }
        if c.drawer_count > 0.0 {
            add(
                "blindWidthMm",
                "Blind corner units take doors, not drawers.".into(),
            );
        }
        if c.door_count == 0.0 {
            add(
                "doorCount",
                "A blind corner unit needs at least one door next to the blind panel.".into(),
            );
        }
        if c.blind_width_mm > c.width_mm - MIN_DOOR_WIDTH_MM - c.door_gap_mm {
            add(
                "blindWidthMm",
                format!(
                    "Leaves no room for a door: at most {} mm on a {} mm wide unit.",
                    c.width_mm - MIN_DOOR_WIDTH_MM - c.door_gap_mm,
                    c.width_mm
                ),
            );
        }
    }
    if c.door_count > 0.0 {
        let door_width =
            (c.width_mm - c.blind_width_mm - c.door_gap_mm * c.door_count) / c.door_count;
        if door_width < MIN_DOOR_WIDTH_MM {
            add(
                "doorCount",
                format!("Doors would be {door_width:.1} mm wide (minimum {MIN_DOOR_WIDTH_MM})."),
            );
        }
        if door_width > MAX_DOOR_WIDTH_MM {
            add(
                "doorCount",
                format!("Doors would be {door_width:.1} mm wide (maximum {MAX_DOOR_WIDTH_MM}): add more doors."),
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

fn join_mm(values: &[Len]) -> String {
    values
        .iter()
        .map(|v| fmt_mm(*v))
        .collect::<Vec<_>>()
        .join(" / ")
}

/// Hinge cup centres measured from the bottom of a door of height `door_h`.
fn hinge_positions(door_h: Len, count: i64) -> Vec<Len> {
    // Short doors move the cups in from the ends so neighbouring 35 mm cups
    // stay at least HINGE_MIN_SPACING_MM apart (a 200 mm door used to get two
    // cups drilled in the same place).
    let spacing = mm(HINGE_MIN_SPACING_MM) * (count - 1).max(1);
    let end = mm(HINGE_END_OFFSET_MM)
        .min((door_h - spacing) / 2)
        .max(mm(HINGE_MIN_END_OFFSET_MM));
    let span = (door_h - 2 * end).max(0);
    if count < 2 {
        return vec![end.min(door_h); count.max(0) as usize];
    }
    (0..count)
        .map(|i| end + div_round(i * span, count - 1))
        .collect()
}

fn hw_line(
    kind: HardwareKind,
    name: &str,
    spec: String,
    qty: i64,
    unit: &str,
    unit_cost: i64,
) -> HardwareLine {
    HardwareLine {
        kind,
        name: name.into(),
        spec,
        qty,
        unit: unit.into(),
        unit_cost,
        cost: unit_cost * qty,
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
    let gap = mm(c.door_gap_mm);
    let hc = h - toe;
    let grooved = c.back_type == BackType::Grooved;
    let carcass_id = c.carcass_material.id.clone();
    let back_id = c.back_material.id.clone();

    // With an overlay back the carcass parts are shortened by the back thickness.
    let carcass_depth = if grooved { d } else { d - bt };
    let z_carcass_back = if grooved { 0 } else { bt };
    let z_back_face = mm(back_face_mm(c));
    let inner_w = w - 2 * t;
    let inner_d = d - z_back_face;

    let partitions = c.partition_count as i64;
    let bays = partitions + 1;
    let bays_clear = inner_w - partitions * t;
    // Bay i (0-based) starts here; widths differ by at most 0.1 mm from rounding.
    let bay_x = |i: i64| t + div_round(i * bays_clear, bays) + i * t;
    let bay_w = bays_clear / bays;

    let drawers = c.drawer_count as i64;
    let doors = c.door_count as i64;
    let (front_h_mm, door_h_mm) = front_heights_mm(c);
    let front_h = mm(front_h_mm);
    let door_h = mm(door_h_mm);
    let runner = runner_length_mm(c).map(mm).unwrap_or(0);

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
    let rail_note = format!(
        "Hanging rail sockets {HANGING_RAIL_DROP_MM} mm below the top, centred in depth (left bay)"
    );

    // Bottom edge (y) of drawer front j, counted from the top drawer.
    let front_y = |j: i64| toe + hc - div_round(gap, 2) - j * (front_h + gap) - front_h;

    let mut side_machining = groove_note.clone();
    if drawers > 0 {
        let heights: Vec<Len> = (0..drawers)
            .map(|j| front_y(j) + mm(DRAWER_FRONT_OVERHANG_MM) - toe)
            .collect();
        side_machining.push(format!(
            "Drawer runners {} mm: bottom of box at {} mm above the carcass bottom edge",
            fmt_mm(runner),
            join_mm(&heights)
        ));
    }
    if c.hanging_rail {
        side_machining.push(rail_note.clone());
    }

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
        machining: side_machining,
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

    // Back: one panel, or equal vertical strips when it is wider than the sheet allows.
    let clr = mm(BACK_GROOVE_CLEARANCE_MM);
    let (back_w, back_h, back_x, back_y, back_z) = if grooved {
        let half = div_round(clr, 2);
        (
            inner_w + 2 * g - clr,
            hc - 2 * t + 2 * g - clr,
            t - g + half,
            toe + t - g + half,
            s,
        )
    } else {
        (w, hc, 0, toe, 0)
    };
    let pieces = back_pieces(back_w, back_h, &c.back_material);
    let piece_w = div_round(back_w, pieces);
    let mut back_machining = if grooved {
        vec![]
    } else {
        vec!["Fix to rear edges of carcass".to_string()]
    };
    if pieces > 1 {
        back_machining.push(format!(
            "Back in {pieces} strips butted side by side: back every joint with a partition or a fixing batten"
        ));
    }
    specs.push(PanelSpec {
        id: "P04",
        name: if grooved {
            "Back (grooved)"
        } else {
            "Back (overlay)"
        },
        role: PanelRole::Back,
        qty: pieces,
        material_id: back_id.clone(),
        thickness: bt,
        length: back_h,
        width: piece_w,
        grain: Grain::None,
        edges: vec![],
        machining: back_machining,
    });
    for i in 0..pieces {
        place(
            "P04",
            PanelRole::Back,
            [back_x + i * piece_w, back_y, back_z],
            [piece_w, back_h, bt],
        );
    }

    let n = c.shelf_count as i64;
    let first_shelf_bay = if c.hanging_rail { 1 } else { 0 };
    let shelf_qty = n * (bays - first_shelf_bay);
    if shelf_qty > 0 {
        let clearance = mm(c.shelf_clearance_mm);
        let shelf_len = bay_w - clearance;
        let shelf_depth = d - mm(c.shelf_front_setback_mm) - z_back_face;
        specs.push(PanelSpec {
            id: "P05",
            name: "Shelf",
            role: PanelRole::Shelf,
            qty: shelf_qty,
            material_id: carcass_id.clone(),
            thickness: t,
            length: shelf_len,
            width: shelf_depth,
            grain: Grain::Length,
            edges: vec![Edge::L1],
            machining: vec![format!(
                "Sits on {SHELF_SUPPORTS_PER_SHELF} shelf pins (5 mm holes)"
            )],
        });
        // Clear height the shelves share: the whole interior, or the part below the drawers.
        let region = if drawers > 0 {
            door_h + div_round(gap, 2) - t
        } else {
            hc - 2 * t
        };
        for bay in first_shelf_bay..bays {
            for i in 1..=n {
                // Distribute the clear height exactly across n + 1 openings.
                let y = toe + t + div_round(i * (region - n * t), n + 1) + (i - 1) * t;
                place(
                    "P05",
                    PanelRole::Shelf,
                    [bay_x(bay) + div_round(clearance, 2), y, z_back_face],
                    [shelf_len, t, shelf_depth],
                );
            }
        }
    }

    let blind = mm(c.blind_width_mm);
    // Doors cover the front beside the blind panel.
    let doors_x0 = if blind > 0 && c.blind_side == BlindSide::Left {
        blind
    } else {
        0
    };
    if blind > 0 {
        specs.push(PanelSpec {
            id: "P13",
            name: "Blind panel",
            role: PanelRole::BlindPanel,
            qty: 1,
            material_id: carcass_id.clone(),
            thickness: t,
            length: door_h,
            width: blind - gap,
            grain: Grain::Length,
            edges: vec![Edge::L1, Edge::L2, Edge::W1, Edge::W2],
            machining: vec![
                "Fixed panel: screw on from inside the carcass. It sits behind the next run in the corner.".into(),
            ],
        });
        let x = if c.blind_side == BlindSide::Left {
            div_round(gap, 2)
        } else {
            w - blind + div_round(gap, 2)
        };
        place(
            "P13",
            PanelRole::BlindPanel,
            [x, toe + div_round(gap, 2), d],
            [blind - gap, door_h, t],
        );
    }

    if doors > 0 {
        let door_w = div_round(w - blind - gap * doors, doors);
        let hinges = hinges_per_door(door_h_mm);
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
            machining: vec![format!(
                "Hinge cups: {hinges} x 35 mm dia, centre 22.5 mm from the hinge edge, at {} mm from the bottom (check your hinge template)",
                join_mm(&hinge_positions(door_h, hinges))
            )],
        });
        for i in 0..doors {
            place(
                "P06",
                PanelRole::Door,
                [
                    doors_x0 + div_round(gap, 2) + i * (door_w + gap),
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
            material_id: carcass_id.clone(),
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

    if partitions > 0 {
        specs.push(PanelSpec {
            id: "P08",
            name: "Partition",
            role: PanelRole::Partition,
            qty: partitions,
            material_id: carcass_id.clone(),
            thickness: t,
            length: hc - 2 * t,
            width: inner_d,
            grain: Grain::Length,
            edges: vec![Edge::L1],
            machining: if c.hanging_rail {
                vec![format!("First partition only: {rail_note}")]
            } else {
                vec![]
            },
        });
        for i in 1..=partitions {
            place(
                "P08",
                PanelRole::Partition,
                [bay_x(i) - t, toe + t, z_back_face],
                [t, hc - 2 * t, inner_d],
            );
        }
    }

    if drawers > 0 {
        let clear = mm(c.drawer_side_clearance_mm);
        let box_w = inner_w - 2 * clear;
        let overhang = mm(DRAWER_FRONT_OVERHANG_MM);
        let box_h = front_h - 2 * overhang - bt;
        let front_w = w - gap;
        specs.push(PanelSpec {
            id: "P09",
            name: "Drawer front",
            role: PanelRole::DrawerFront,
            qty: drawers,
            material_id: carcass_id.clone(),
            thickness: t,
            length: front_w,
            width: front_h,
            grain: Grain::Length,
            edges: vec![Edge::L1, Edge::L2, Edge::W1, Edge::W2],
            machining: vec!["Screw to the drawer box from inside".into()],
        });
        specs.push(PanelSpec {
            id: "P10",
            name: "Drawer side",
            role: PanelRole::DrawerSide,
            qty: 2 * drawers,
            material_id: carcass_id.clone(),
            thickness: t,
            length: runner,
            width: box_h,
            grain: Grain::Length,
            edges: vec![Edge::L1],
            machining: vec![format!(
                "Runner {} mm fixed to the outer face",
                fmt_mm(runner)
            )],
        });
        specs.push(PanelSpec {
            id: "P11",
            name: "Drawer end",
            role: PanelRole::DrawerEnd,
            qty: 2 * drawers,
            material_id: carcass_id.clone(),
            thickness: t,
            length: box_w - 2 * t,
            width: box_h,
            grain: Grain::Length,
            edges: vec![Edge::L1],
            machining: vec![],
        });
        specs.push(PanelSpec {
            id: "P12",
            name: "Drawer bottom",
            role: PanelRole::DrawerBottom,
            qty: drawers,
            material_id: back_id,
            thickness: bt,
            length: runner,
            width: box_w,
            grain: Grain::None,
            edges: vec![],
            machining: vec!["Fix under the drawer box".into()],
        });
        let x0 = t + clear;
        let z0 = d - runner;
        for j in 0..drawers {
            let fy = front_y(j);
            place(
                "P09",
                PanelRole::DrawerFront,
                [div_round(gap, 2), fy, d],
                [front_w, front_h, t],
            );
            let yb = fy + overhang;
            place(
                "P12",
                PanelRole::DrawerBottom,
                [x0, yb, z0],
                [box_w, bt, runner],
            );
            for x in [x0, x0 + box_w - t] {
                place(
                    "P10",
                    PanelRole::DrawerSide,
                    [x, yb + bt, z0],
                    [t, box_h, runner],
                );
            }
            for z in [z0, d - t] {
                place(
                    "P11",
                    PanelRole::DrawerEnd,
                    [x0 + t, yb + bt, z],
                    [box_w - 2 * t, box_h, t],
                );
            }
        }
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

    let mut panels = panels;
    panels.extend(laminate_panels(c, &panels));

    // ---- Hardware
    let hw = &c.hardware;
    let mut hardware = Vec::new();
    if doors > 0 {
        hardware.push(hw_line(
            HardwareKind::Hinge,
            "Concealed hinge",
            "35 mm cup, full overlay".into(),
            doors * hinges_per_door(door_h_mm),
            "pcs",
            rupees(hw.hinge),
        ));
    }
    if drawers > 0 {
        hardware.push(hw_line(
            HardwareKind::DrawerRunner,
            "Drawer runner",
            format!("{} mm side-mount", fmt_mm(runner)),
            drawers,
            "pairs",
            rupees(hw.drawer_runner_pair),
        ));
    }
    if doors + drawers > 0 {
        hardware.push(hw_line(
            HardwareKind::Handle,
            "Handle",
            String::new(),
            doors + drawers,
            "pcs",
            rupees(hw.handle),
        ));
    }
    if shelf_qty > 0 {
        hardware.push(hw_line(
            HardwareKind::ShelfSupport,
            "Shelf pin",
            "5 mm".into(),
            shelf_qty * SHELF_SUPPORTS_PER_SHELF,
            "pcs",
            rupees(hw.shelf_support),
        ));
    }
    if c.hanging_rail {
        let rail = bay_w;
        // Rail length in 0.1 mm x paise per metre / 10_000, rounded half up.
        let unit = (rail * rupees(hw.hanging_rail_per_meter) + 5_000) / 10_000;
        hardware.push(hw_line(
            HardwareKind::HangingRail,
            "Hanging rail",
            format!("{} mm with 2 end sockets", fmt_mm(rail)),
            1,
            "pcs",
            unit,
        ));
    }

    Ok(CabinetResult {
        engine_version: ENGINE_VERSION.into(),
        panels,
        boxes,
        edge_band_length,
        hardware,
    })
}

/// Laminate faces per board piece: (exterior, interior). Sides are handled
/// separately because only exposed sides get the exterior laminate.
fn faces(role: PanelRole) -> (i64, i64) {
    match role {
        PanelRole::Top | PanelRole::Bottom | PanelRole::Shelf | PanelRole::Partition => (0, 2),
        PanelRole::Door | PanelRole::DrawerFront | PanelRole::BlindPanel => (1, 1),
        PanelRole::Plinth | PanelRole::Filler => (1, 0),
        _ => (0, 0),
    }
}

/// Laminate pieces for every finished face: cut `overhang` larger on each edge
/// than the finished board, pressed on, then trimmed flush.
pub(crate) fn laminate_panels(c: &CabinetConfig, boards: &[Panel]) -> Vec<Panel> {
    let f = &c.finish;
    if f.exterior.is_none() && f.interior.is_none() {
        return vec![];
    }
    let over = mm(f.overhang_mm);
    let mut out = Vec::new();
    for p in boards {
        let (ext, int) = if p.role == PanelRole::Side {
            let exposed = match f.exposed_sides {
                ExposedSides::Both => 2,
                ExposedSides::Left | ExposedSides::Right => 1,
                ExposedSides::None => 0,
            };
            (exposed, 2 * p.qty - exposed)
        } else {
            let (e, i) = faces(p.role);
            (e * p.qty, i * p.qty)
        };
        for (lam, count, tag, label, face) in [
            (&f.exterior, ext, "E", "outer", "outer face"),
            (&f.interior, int, "I", "inner", "inner face"),
        ] {
            let Some(m) = lam else { continue };
            if count == 0 {
                continue;
            }
            let side_note = if p.role == PanelRole::Side && tag == "E" {
                match f.exposed_sides {
                    ExposedSides::Left => " (left side only)",
                    ExposedSides::Right => " (right side only)",
                    _ => "",
                }
            } else {
                ""
            };
            let length = p.finished_length + 2 * over;
            let width = p.finished_width + 2 * over;
            out.push(Panel {
                id: format!("L-{}-{tag}", p.id),
                name: format!("{} laminate ({label})", p.name),
                role: PanelRole::Laminate,
                qty: count,
                material_id: m.id.clone(),
                thickness: mm(m.thickness_mm),
                finished_length: length,
                finished_width: width,
                cut_length: length,
                cut_width: width,
                grain: if m.has_grain { p.grain } else { Grain::None },
                edges: vec![],
                machining: vec![format!(
                    "Press on the {face} of {} {}{side_note}; trim flush after pressing",
                    p.id, p.name
                )],
            });
        }
    }
    out
}

/// Gap left between neighbouring cabinets in the combined 3D view.
pub const COMBINED_VIEW_GAP_MM: f64 = 100.0;

/// Merge per-cabinet results into one project result. With several cabinets,
/// panel ids get a `C<n>-` prefix so parts from different cabinets never share
/// an id. Boxes are laid out left to right, or placed on their walls when the
/// project has a room layout. Identical hardware lines are summed.
pub fn combine(
    results: Vec<CabinetResult>,
    configs: &[&CabinetConfig],
    poses: Option<&[crate::layout::Pose]>,
) -> CabinetResult {
    if results.len() == 1 && poses.is_none() {
        return results.into_iter().next().expect("one result");
    }
    let multi = results.len() > 1;
    let mut panels = Vec::new();
    let mut boxes = Vec::new();
    let mut edge_band_length = 0;
    let mut hardware: Vec<HardwareLine> = Vec::new();
    let mut x_offset: Len = 0;
    for (i, (r, c)) in results.into_iter().zip(configs).enumerate() {
        let prefix = if multi {
            format!("C{}-", i + 1)
        } else {
            String::new()
        };
        panels.extend(r.panels.into_iter().map(|mut p| {
            p.id = format!("{prefix}{}", p.id);
            p
        }));
        let width = mm(c.width_mm);
        boxes.extend(r.boxes.into_iter().map(|mut b| {
            b.panel_id = format!("{prefix}{}", b.panel_id);
            match poses {
                Some(p) => crate::layout::pose_box(&mut b, &p[i], width),
                None => b.x += x_offset,
            }
            b
        }));
        x_offset += width + mm(COMBINED_VIEW_GAP_MM);
        edge_band_length += r.edge_band_length;
        for line in r.hardware {
            match hardware.iter_mut().find(|h| {
                h.kind == line.kind && h.spec == line.spec && h.unit_cost == line.unit_cost
            }) {
                Some(h) => {
                    h.qty += line.qty;
                    h.cost += line.cost;
                }
                None => hardware.push(line),
            }
        }
    }
    hardware.sort_by(|a, b| (a.kind, &a.spec, a.unit_cost).cmp(&(b.kind, &b.spec, b.unit_cost)));
    CabinetResult {
        engine_version: ENGINE_VERSION.into(),
        panels,
        boxes,
        edge_band_length,
        hardware,
    }
}
