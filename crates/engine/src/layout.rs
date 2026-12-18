//! Room layout: cabinets in runs along a back wall and optional side walls,
//! filler strips for small gaps, countertop length, and 3D placement.
//!
//! World frame: the back wall is the plane z = 0 with cabinets facing +z; the
//! left wall is x = 0 (cabinets face +x); the right wall is x = back wall
//! length (cabinets face -x). The back wall's runs start in the left corner and
//! own both corners; side-wall runs start in front of the back wall's cabinets.

use crate::cabinet::laminate_panels;
use crate::error::{EngineResult, ValidationError};
use crate::types::*;
use crate::units::{fmt_mm, mm, rupees, Len, Paise};

pub const MAX_WALLS: usize = 3;

/// Where one cabinet (or filler) sits: which wall, how far along it, how high.
#[derive(Debug, Clone, Copy)]
pub struct Pose {
    pub side: WallSide,
    pub offset: Len,
    pub elevation: Len,
    pub back_len: Len,
}

pub struct LayoutPlan {
    pub poses: Vec<Pose>,
    pub result: LayoutResult,
    pub panels: Vec<Panel>,
    pub boxes: Vec<AssemblyBox>,
}

/// Move a box from cabinet coordinates (x across the front, z back to front)
/// onto its wall. `width` is the cabinet's width.
pub fn pose_box(b: &mut AssemblyBox, pose: &Pose, width: Len) {
    let (lx, lz, sx, sz) = (b.x, b.z, b.sx, b.sz);
    match pose.side {
        WallSide::Back => b.x = pose.offset + lx,
        WallSide::Left => {
            b.x = lz;
            b.sx = sz;
            b.z = pose.offset + (width - (lx + sx));
            b.sz = sx;
        }
        WallSide::Right => {
            b.x = pose.back_len - (lz + sz);
            b.sx = sz;
            b.z = pose.offset + lx;
            b.sz = sx;
        }
    }
    b.y += pose.elevation;
}

/// Countertop length in 0.1 mm at a price per metre in rupees -> paise.
pub fn countertop_cost(length: Len, price_per_meter: f64) -> Paise {
    (length * rupees(price_per_meter) + 5_000) / 10_000
}

fn validate(layout: &RoomLayout, cabinets: usize) -> Vec<ValidationError> {
    let mut errors = Vec::new();
    let mut add = |f: String, m: String| errors.push(ValidationError::new(f, m));
    if layout.walls.is_empty() || layout.walls.len() > MAX_WALLS {
        add(
            "layout.walls".into(),
            "A room has one to three walls with cabinets.".into(),
        );
        return errors;
    }
    let sides: Vec<WallSide> = layout.walls.iter().map(|w| w.side).collect();
    for (i, side) in sides.iter().enumerate() {
        if sides[..i].contains(side) {
            add(
                format!("layout.walls.{i}.side"),
                "Each wall side can be used once.".into(),
            );
        }
    }
    if !sides.contains(&WallSide::Back) {
        add(
            "layout.walls".into(),
            "Add the back wall: side walls run from its corners.".into(),
        );
    }
    for (i, w) in layout.walls.iter().enumerate() {
        if !w.length_mm.is_finite() || !(300.0..=10_000.0).contains(&w.length_mm) {
            add(
                format!("layout.walls.{i}.lengthMm"),
                "Wall length must be between 300 and 10000 mm.".into(),
            );
        }
        if !w.height_mm.is_finite() || !(0.0..=6_000.0).contains(&w.height_mm) {
            add(
                format!("layout.walls.{i}.heightMm"),
                "Wall height must be between 0 and 6000 mm.".into(),
            );
        }
        if w.openings.len() > 20 {
            add(
                format!("layout.walls.{i}.openings"),
                "At most 20 openings per wall.".into(),
            );
        }
    }
    if layout.placements.len() != cabinets {
        add(
            "layout.placements".into(),
            format!(
                "Place every cabinet on a wall ({} placed, {cabinets} cabinets).",
                layout.placements.len()
            ),
        );
    }
    for (i, p) in layout.placements.iter().enumerate() {
        if p.wall >= layout.walls.len() {
            add(
                format!("layout.placements.{i}.wall"),
                "Pick one of the room's walls.".into(),
            );
        }
        if !p.elevation_mm.is_finite() || !(0.0..=2_400.0).contains(&p.elevation_mm) {
            add(
                format!("layout.placements.{i}.elevationMm"),
                "Height from the floor must be between 0 and 2400 mm.".into(),
            );
        }
    }
    if !layout.max_filler_mm.is_finite() || !(0.0..=300.0).contains(&layout.max_filler_mm) {
        add(
            "layout.maxFillerMm".into(),
            "Largest filler must be between 0 and 300 mm.".into(),
        );
    }
    if !layout.countertop_price_per_meter.is_finite()
        || !(0.0..=100_000.0).contains(&layout.countertop_price_per_meter)
    {
        add(
            "layout.countertopPricePerMeter".into(),
            "Countertop price must be between 0 and 100000.".into(),
        );
    }
    errors
}

pub fn plan_layout(layout: &RoomLayout, configs: &[&CabinetConfig]) -> EngineResult<LayoutPlan> {
    let errors = validate(layout, configs.len());
    if !errors.is_empty() {
        return Err(errors);
    }
    let back = layout
        .walls
        .iter()
        .position(|w| w.side == WallSide::Back)
        .expect("validated");
    let back_len = mm(layout.walls[back].length_mm);
    let upper_of = |i: usize| layout.placements[i].elevation_mm > 0.0;

    // Corner depth a side-wall run must clear: the deepest back-wall cabinet of the same tier.
    let corner_depth = |upper: bool| -> Len {
        (0..configs.len())
            .filter(|&i| layout.placements[i].wall == back && upper_of(i) == upper)
            .map(|i| mm(configs[i].depth_mm))
            .max()
            .unwrap_or(0)
    };

    let mut poses = vec![
        Pose {
            side: WallSide::Back,
            offset: 0,
            elevation: 0,
            back_len
        };
        configs.len()
    ];
    let mut runs = Vec::new();
    let mut panels = Vec::new();
    let mut boxes = Vec::new();
    let mut errors = Vec::new();

    for (wi, wall) in layout.walls.iter().enumerate() {
        for upper in [false, true] {
            let members: Vec<usize> = (0..configs.len())
                .filter(|&i| layout.placements[i].wall == wi && upper_of(i) == upper)
                .collect();
            if members.is_empty() {
                continue;
            }
            let start = if wall.side == WallSide::Back {
                0
            } else {
                corner_depth(upper)
            };
            let available = mm(wall.length_mm) - start;
            let mut offset = start;
            for &i in &members {
                poses[i] = Pose {
                    side: wall.side,
                    offset,
                    elevation: mm(layout.placements[i].elevation_mm),
                    back_len,
                };
                offset += mm(configs[i].width_mm);
            }
            let used = offset - start;
            let tier = if upper { "wall units" } else { "base units" };
            if used > available {
                errors.push(ValidationError::new(
                    format!("layout.walls.{wi}.lengthMm"),
                    format!(
                        "{} on the {} need {} mm but only {} mm is free{}.",
                        capitalise(tier),
                        wall.name,
                        fmt_mm(used),
                        fmt_mm(available),
                        if start > 0 { " after the corner" } else { "" }
                    ),
                ));
                continue;
            }
            let gap = available - used;
            let (filler, open) = if gap > 0 && gap <= mm(layout.max_filler_mm) {
                (gap, 0)
            } else {
                (0, gap)
            };
            if filler > 0 {
                let last = *members.last().expect("non-empty run");
                let c = configs[last];
                let tallest = members
                    .iter()
                    .map(|&i| configs[i])
                    .max_by(|a, b| {
                        (a.height_mm - a.toe_kick_height_mm)
                            .total_cmp(&(b.height_mm - b.toe_kick_height_mm))
                    })
                    .expect("non-empty run");
                let toe = mm(tallest.toe_kick_height_mm);
                let h = mm(tallest.height_mm) - toe;
                let t = mm(c.carcass_material.thickness_mm);
                let id = format!("F{}", runs.len() + 1);
                let panel = Panel {
                    id: id.clone(),
                    name: format!("Filler ({}, {tier})", wall.name),
                    role: PanelRole::Filler,
                    qty: 1,
                    material_id: c.carcass_material.id.clone(),
                    thickness: t,
                    finished_length: h,
                    finished_width: filler,
                    cut_length: h,
                    cut_width: filler,
                    grain: Grain::Length,
                    edges: vec![],
                    machining: vec![format!(
                        "Scribe to the wall on site; fix to the side of cabinet C{}",
                        last + 1
                    )],
                };
                let mut b = AssemblyBox {
                    panel_id: id,
                    role: PanelRole::Filler,
                    x: 0,
                    y: toe,
                    z: mm(c.depth_mm),
                    sx: filler,
                    sy: h,
                    sz: t,
                };
                let pose = Pose {
                    side: wall.side,
                    offset,
                    elevation: mm(layout.placements[last].elevation_mm),
                    back_len,
                };
                pose_box(&mut b, &pose, filler);
                boxes.push(b);
                panels.extend(laminate_panels(c, std::slice::from_ref(&panel)));
                panels.push(panel);
            }
            runs.push(RunResult {
                wall: wi,
                wall_name: wall.name.clone(),
                upper,
                cabinets: members,
                start,
                available,
                used,
                filler,
                open,
            });
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    let countertop_length = runs
        .iter()
        .filter(|r| !r.upper)
        .map(|r| r.used + r.filler)
        .sum();
    Ok(LayoutPlan {
        poses,
        result: LayoutResult {
            runs,
            countertop_length,
        },
        panels,
        boxes,
    })
}

fn capitalise(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}
