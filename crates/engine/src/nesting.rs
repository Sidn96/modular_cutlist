//! Guillotine sheet nesting with kerf, trim, grain and offcuts, plus an
//! independent validator that proves every layout is guillotine-cuttable and
//! produces the cut sequence.

use std::collections::BTreeSet;

use crate::error::{EngineResult, ValidationError};
use crate::types::*;
use crate::units::{fmt_mm, mm, Len};

pub const NESTING_VERSION: &str = "guillotine-multistrategy-0.4.0";

#[derive(Debug, Clone)]
struct PartInstance {
    key: String,
    panel_id: String,
    label: String,
    /// Along the grain (panel length).
    length: Len,
    width: Len,
    grain: bool,
}

#[derive(Debug, Clone)]
struct OpenSheet {
    placements: Vec<Placement>,
    free: Vec<Rect>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FitRule {
    ShortSide,
    Area,
    LongSide,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SplitRule {
    ShorterLeftoverAxis,
    LongerLeftoverAxis,
}

type SortFn = fn(&PartInstance, &PartInstance) -> std::cmp::Ordering;

const SORTS: [SortFn; 5] = [
    |a, b| (b.length * b.width).cmp(&(a.length * a.width)),
    |a, b| b.length.max(b.width).cmp(&a.length.max(a.width)),
    |a, b| b.width.cmp(&a.width).then(b.length.cmp(&a.length)),
    |a, b| b.length.cmp(&a.length).then(b.width.cmp(&a.width)),
    |a, b| (b.length + b.width).cmp(&(a.length + a.width)),
];
const FITS: [FitRule; 3] = [FitRule::ShortSide, FitRule::Area, FitRule::LongSide];
const SPLITS: [SplitRule; 2] = [
    SplitRule::ShorterLeftoverAxis,
    SplitRule::LongerLeftoverAxis,
];

pub fn validate_nest_config(cfg: &NestConfig) -> Vec<ValidationError> {
    let mut errors = Vec::new();
    for (field, v, min, max) in [
        ("kerfMm", cfg.kerf_mm, 0.0, 10.0),
        ("trimMm", cfg.trim_mm, 0.0, 50.0),
        ("minOffcutLengthMm", cfg.min_offcut_length_mm, 50.0, 2000.0),
        ("minOffcutWidthMm", cfg.min_offcut_width_mm, 50.0, 2000.0),
    ] {
        if !v.is_finite() {
            errors.push(ValidationError::new(field, "Enter a number."));
        } else if v < min || v > max {
            errors.push(ValidationError::new(
                field,
                format!("Must be between {min} and {max}."),
            ));
        }
    }
    if cfg.stock_offcuts.len() > MAX_STOCK_OFFCUTS {
        errors.push(ValidationError::new(
            "stockOffcuts",
            format!("At most {MAX_STOCK_OFFCUTS} stock offcuts per plan."),
        ));
    }
    for (i, o) in cfg.stock_offcuts.iter().enumerate() {
        let ok = |v: f64| v.is_finite() && v > 0.0 && v <= 6000.0;
        if !ok(o.length_mm) || !ok(o.width_mm) {
            errors.push(ValidationError::new(
                format!("stockOffcuts.{i}"),
                "Offcut sizes must be between 0 and 6000 mm.",
            ));
        }
    }
    errors
}

/// Most stock offcuts one plan may draw from.
pub const MAX_STOCK_OFFCUTS: usize = 200;

/// Nest all panels, grouped by material. Kerf is handled by giving each part one
/// extra kerf of room on its far sides and growing the usable area by one kerf,
/// so the last part in a row needs no cut beyond the trimmed edge.
pub fn nest_panels(
    panels: &[Panel],
    materials: &[SheetMaterial],
    cfg: &NestConfig,
) -> EngineResult<NestResult> {
    let cfg_errors = validate_nest_config(cfg);
    if !cfg_errors.is_empty() {
        return Err(cfg_errors);
    }
    // Parts are tracked by key (`id`, or `id-N` when qty > 1). Two parts with one
    // key would be confused for each other when filling stock offcuts and one
    // would silently go missing, so refuse them outright.
    let mut keys = BTreeSet::new();
    for p in panels {
        for i in 0..p.qty.max(0) {
            let key = if p.qty > 1 { format!("{}-{}", p.id, i + 1) } else { p.id.clone() };
            if !keys.insert(key.clone()) {
                return Err(vec![ValidationError::new(
                    "panels",
                    format!("Two parts share the id \"{key}\": every part needs its own id."),
                )]);
            }
        }
    }
    let kerf = mm(cfg.kerf_mm);
    let trim = mm(cfg.trim_mm);
    let (min_l, min_w) = (mm(cfg.min_offcut_length_mm), mm(cfg.min_offcut_width_mm));
    let mut errors = Vec::new();
    let mut sheets: Vec<SheetLayout> = Vec::new();
    let mut sheets_saved: Vec<SheetsSaved> = Vec::new();

    let material_ids: BTreeSet<&str> = panels.iter().map(|p| p.material_id.as_str()).collect();
    for material_id in material_ids {
        let Some(material) = materials.iter().find(|m| m.id == material_id) else {
            errors.push(ValidationError::new(
                "material",
                format!("Unknown material \"{material_id}\"."),
            ));
            continue;
        };
        let l = mm(material.sheet_length_mm);
        let wd = mm(material.sheet_width_mm);
        let usable = Rect {
            x: trim,
            y: trim,
            w: l - 2 * trim + kerf,
            h: wd - 2 * trim + kerf,
        };

        let mut parts = Vec::new();
        for p in panels.iter().filter(|p| p.material_id == material_id) {
            for i in 0..p.qty {
                parts.push(PartInstance {
                    key: if p.qty > 1 {
                        format!("{}-{}", p.id, i + 1)
                    } else {
                        p.id.clone()
                    },
                    panel_id: p.id.clone(),
                    label: p.name.clone(),
                    length: p.cut_length,
                    width: p.cut_width,
                    grain: p.grain == Grain::Length && material.has_grain,
                });
            }
        }

        // A part that does not fit an empty sheet fails under every strategy: report it once.
        parts.retain(|part| {
            if find_best(part, &[vec![usable]], kerf, FitRule::ShortSide).is_some() {
                return true;
            }
            errors.push(ValidationError::new(
                "nesting",
                format!(
                    "{} ({} x {} mm) does not fit on a {} sheet after trim{}.",
                    part.label,
                    fmt_mm(part.length),
                    fmt_mm(part.width),
                    material.name,
                    if part.grain {
                        " with grain kept along the sheet"
                    } else {
                        ""
                    }
                ),
            ));
            false
        });
        if parts.is_empty() {
            continue;
        }

        // Stock offcuts first, largest first. Their edges are already cut, so no trim.
        let mut stock: Vec<&StockOffcut> = cfg
            .stock_offcuts
            .iter()
            .filter(|o| o.material_id == material_id)
            .collect();
        stock.sort_by(|a, b| {
            (mm(b.length_mm) * mm(b.width_mm))
                .cmp(&(mm(a.length_mm) * mm(a.width_mm)))
                .then_with(|| a.id.cmp(&b.id))
        });
        let mut trial: Vec<SheetLayout> = Vec::new();
        let mut rest = parts.clone();
        for o in &stock {
            if rest.is_empty() {
                break;
            }
            let (ol, ow) = (mm(o.length_mm), mm(o.width_mm));
            let region = Rect {
                x: 0,
                y: 0,
                w: ol + kerf,
                h: ow + kerf,
            };
            let (sheet, left) = best_fill(&rest, region, kerf, cfg.level);
            if sheet.placements.is_empty() {
                continue;
            }
            rest = left;
            let placed: i64 = sheet.placements.iter().map(|p| p.w * p.h).sum();
            trial.push(SheetLayout {
                index: 0,
                material_id: material_id.to_string(),
                material_name: material.name.clone(),
                sheet_length: ol,
                sheet_width: ow,
                trim: 0,
                kerf,
                offcuts: offcuts_from(
                    &sheet.free,
                    ol,
                    ow,
                    mm(cfg.min_offcut_length_mm),
                    mm(cfg.min_offcut_width_mm),
                ),
                placements: sheet.placements,
                cuts: vec![],
                utilization: placed as f64 / (ol * ow) as f64,
                offcut_id: Some(o.id.clone()),
            });
        }
        // Use the offcuts only if they mean fewer new sheets; otherwise they stay
        // in stock for a job where they help.
        let open = if trial.is_empty() {
            best_packing(&parts, usable, kerf, cfg.level)
        } else {
            let baseline = best_packing(&parts, usable, kerf, cfg.level);
            let with = if rest.is_empty() {
                vec![]
            } else {
                best_packing(&rest, usable, kerf, cfg.level)
            };
            if with.len() < baseline.len() {
                sheets_saved.push(SheetsSaved {
                    material_id: material_id.to_string(),
                    sheets: (baseline.len() - with.len()) as u32,
                });
                for mut layout in trial.drain(..) {
                    layout.index = sheets.len() as u32 + 1;
                    match validate_layout(&layout) {
                        Ok(cuts) => {
                            layout.offcuts = offcuts_after_cuts(&layout.offcuts, &cuts, kerf, min_l, min_w);
                            layout.cuts = cuts;
                        }
                        Err(e) => errors.extend(e),
                    }
                    sheets.push(layout);
                }
                with
            } else {
                baseline
            }
        };
        let usable_area = ((l - 2 * trim) * (wd - 2 * trim)) as f64;
        for s in open {
            let placed: i64 = s.placements.iter().map(|p| p.w * p.h).sum();
            let mut layout = SheetLayout {
                index: sheets.len() as u32 + 1,
                material_id: material_id.to_string(),
                material_name: material.name.clone(),
                sheet_length: l,
                sheet_width: wd,
                trim,
                kerf,
                offcuts: offcuts_from(
                    &s.free,
                    l - trim,
                    wd - trim,
                    mm(cfg.min_offcut_length_mm),
                    mm(cfg.min_offcut_width_mm),
                ),
                placements: s.placements,
                cuts: vec![],
                utilization: placed as f64 / usable_area,
                offcut_id: None,
            };
            match validate_layout(&layout) {
                Ok(cuts) => {
                    layout.offcuts = offcuts_after_cuts(&layout.offcuts, &cuts, kerf, min_l, min_w);
                    layout.cuts = cuts;
                }
                Err(e) => errors.extend(e),
            }
            sheets.push(layout);
        }
    }

    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(NestResult {
        version: NESTING_VERSION.into(),
        sheets,
        sheets_saved,
    })
}

/// Run every sort x fit x split combination in a fixed order and keep the packing
/// with the fewest sheets; ties go to the packing that fills early sheets most
/// (waste collects on the last sheet), then to the earlier strategy.
fn best_packing(
    parts: &[PartInstance],
    usable: Rect,
    kerf: Len,
    level: NestLevel,
) -> Vec<OpenSheet> {
    let (sorts, fits, splits): (&[SortFn], &[FitRule], &[SplitRule]) = match level {
        NestLevel::Basic => (&SORTS[..1], &FITS[..1], &SPLITS[..1]),
        NestLevel::Standard => (&SORTS[..1], &FITS, &SPLITS),
        NestLevel::Advanced => (&SORTS, &FITS, &SPLITS),
    };
    let mut best: Option<(Vec<OpenSheet>, i128)> = None;
    for sort in sorts {
        let mut ordered = parts.to_vec();
        ordered.sort_by(|a, b| sort(a, b).then_with(|| a.key.cmp(&b.key)));
        for &fit in fits {
            for &split in splits {
                let sheets = pack(&ordered, usable, kerf, fit, split);
                let score: i128 = sheets
                    .iter()
                    .map(|s| {
                        let a = s
                            .placements
                            .iter()
                            .map(|p| (p.w * p.h) as i128)
                            .sum::<i128>();
                        a * a
                    })
                    .sum();
                let better = match &best {
                    None => true,
                    Some((b, bs)) => {
                        sheets.len() < b.len() || (sheets.len() == b.len() && score > *bs)
                    }
                };
                if better {
                    best = Some((sheets, score));
                }
            }
        }
    }
    best.map(|(s, _)| s).unwrap_or_default()
}

/// Put as much part area as possible on one fixed region (a stock offcut),
/// trying the same strategies as `best_packing`. Returns the filled region and
/// the parts that did not go on it, in their original order.
fn best_fill(
    parts: &[PartInstance],
    region: Rect,
    kerf: Len,
    level: NestLevel,
) -> (OpenSheet, Vec<PartInstance>) {
    let (sorts, fits, splits): (&[SortFn], &[FitRule], &[SplitRule]) = match level {
        NestLevel::Basic => (&SORTS[..1], &FITS[..1], &SPLITS[..1]),
        NestLevel::Standard => (&SORTS[..1], &FITS, &SPLITS),
        NestLevel::Advanced => (&SORTS, &FITS, &SPLITS),
    };
    let mut best: Option<(OpenSheet, i64)> = None;
    for sort in sorts {
        let mut ordered = parts.to_vec();
        ordered.sort_by(|a, b| sort(a, b).then_with(|| a.key.cmp(&b.key)));
        for &fit in fits {
            for &split in splits {
                let mut sheet = OpenSheet {
                    placements: vec![],
                    free: vec![region],
                };
                for part in &ordered {
                    let Some(c) = find_best(part, std::slice::from_ref(&sheet.free), kerf, fit)
                    else {
                        continue;
                    };
                    let r = sheet.free[c.rect];
                    sheet.placements.push(Placement {
                        key: part.key.clone(),
                        panel_id: part.panel_id.clone(),
                        label: part.label.clone(),
                        x: r.x,
                        y: r.y,
                        w: c.w,
                        h: c.h,
                        rotated: c.rotated,
                        grain: part.grain,
                    });
                    let pieces = split_free(r, c.w + kerf, c.h + kerf, split);
                    sheet.free.splice(c.rect..=c.rect, pieces);
                }
                let area: i64 = sheet.placements.iter().map(|p| p.w * p.h).sum();
                if best.as_ref().is_none_or(|(_, a)| area > *a) {
                    best = Some((sheet, area));
                }
            }
        }
    }
    let (sheet, _) = best.expect("at least one strategy");
    let placed: BTreeSet<&str> = sheet.placements.iter().map(|p| p.key.as_str()).collect();
    let rest = parts
        .iter()
        .filter(|p| !placed.contains(p.key.as_str()))
        .cloned()
        .collect();
    (sheet, rest)
}

/// One greedy guillotine pass. Every part must already be known to fit an empty sheet.
fn pack(
    parts: &[PartInstance],
    usable: Rect,
    kerf: Len,
    fit: FitRule,
    split: SplitRule,
) -> Vec<OpenSheet> {
    let mut open: Vec<OpenSheet> = Vec::new();
    for part in parts {
        let frees: Vec<Vec<Rect>> = open.iter().map(|o| o.free.clone()).collect();
        let choice = match find_best(part, &frees, kerf, fit) {
            Some(c) => c,
            None => {
                open.push(OpenSheet {
                    placements: vec![],
                    free: vec![usable],
                });
                let mut c = find_best(part, &[vec![usable]], kerf, fit)
                    .expect("part was checked to fit an empty sheet");
                c.sheet = open.len() - 1;
                c
            }
        };
        let sheet = &mut open[choice.sheet];
        let r = sheet.free[choice.rect];
        sheet.placements.push(Placement {
            key: part.key.clone(),
            panel_id: part.panel_id.clone(),
            label: part.label.clone(),
            x: r.x,
            y: r.y,
            w: choice.w,
            h: choice.h,
            rotated: choice.rotated,
            grain: part.grain,
        });
        let pieces = split_free(r, choice.w + kerf, choice.h + kerf, split);
        sheet.free.splice(choice.rect..=choice.rect, pieces);
    }
    open
}

#[derive(Debug, Clone, Copy)]
struct Choice {
    sheet: usize,
    rect: usize,
    w: Len,
    h: Len,
    rotated: bool,
    score: (i64, i64),
}

fn orientations(p: &PartInstance) -> Vec<(Len, Len, bool)> {
    let normal = (p.length, p.width, false);
    if p.grain || p.length == p.width {
        vec![normal]
    } else {
        vec![normal, (p.width, p.length, true)]
    }
}

/// Best free rectangle across all open sheets by the fit rule; earlier sheets and rects win ties.
fn find_best(part: &PartInstance, sheets: &[Vec<Rect>], kerf: Len, fit: FitRule) -> Option<Choice> {
    let mut best: Option<Choice> = None;
    for (si, free) in sheets.iter().enumerate() {
        for (ri, r) in free.iter().enumerate() {
            for (w, h, rotated) in orientations(part) {
                let need_w = w + kerf;
                let need_h = h + kerf;
                if need_w > r.w || need_h > r.h {
                    continue;
                }
                let lw = r.w - need_w;
                let lh = r.h - need_h;
                let short = lw.min(lh);
                let long = lw.max(lh);
                let score = match fit {
                    FitRule::ShortSide => (short, long),
                    FitRule::LongSide => (long, short),
                    FitRule::Area => (r.w * r.h - need_w * need_h, short),
                };
                if best.is_none_or(|b| score < b.score) {
                    best = Some(Choice {
                        sheet: si,
                        rect: ri,
                        w,
                        h,
                        rotated,
                        score,
                    });
                }
            }
        }
    }
    best
}

/// Guillotine split of a free rect after placing a w x h part in its corner.
fn split_free(r: Rect, w: Len, h: Len, rule: SplitRule) -> Vec<Rect> {
    let rw = r.w - w;
    let rh = r.h - h;
    let horizontal = match rule {
        SplitRule::ShorterLeftoverAxis => rw < rh,
        SplitRule::LongerLeftoverAxis => rw >= rh,
    };
    let out = if horizontal {
        [
            Rect {
                x: r.x + w,
                y: r.y,
                w: rw,
                h,
            },
            Rect {
                x: r.x,
                y: r.y + h,
                w: r.w,
                h: rh,
            },
        ]
    } else {
        [
            Rect {
                x: r.x + w,
                y: r.y,
                w: rw,
                h: r.h,
            },
            Rect {
                x: r.x,
                y: r.y + h,
                w,
                h: rh,
            },
        ]
    };
    out.into_iter().filter(|f| f.w > 0 && f.h > 0).collect()
}

fn offcuts_from(free: &[Rect], max_x: Len, max_y: Len, min_l: Len, min_w: Len) -> Vec<Rect> {
    let mut out: Vec<Rect> = free
        .iter()
        .map(|f| Rect {
            x: f.x,
            y: f.y,
            w: (f.x + f.w).min(max_x) - f.x,
            h: (f.y + f.h).min(max_y) - f.y,
        })
        .filter(|f| f.w.max(f.h) >= min_l && f.w.min(f.h) >= min_w)
        .collect();
    out.sort_by_key(|f| (f.y, f.x));
    out
}

/// Independently checks a layout: every part inside the trimmed sheet, no two
/// parts closer than one kerf, grain respected, and the whole layout cuttable
/// with straight edge-to-edge cuts. Returns the cut sequence when valid.
pub fn validate_layout(s: &SheetLayout) -> EngineResult<Vec<Cut>> {
    let mut errors = Vec::new();
    let place = format!("Sheet {} ({})", s.index, s.material_name);
    let (min_x, min_y) = (s.trim, s.trim);
    let (max_x, max_y) = (s.sheet_length - s.trim, s.sheet_width - s.trim);

    for p in &s.placements {
        if p.w <= 0 || p.h <= 0 {
            errors.push(ValidationError::new(
                "nesting",
                format!("{place}: {} has no size.", p.key),
            ));
        }
        if p.x < min_x || p.y < min_y || p.x + p.w > max_x || p.y + p.h > max_y {
            errors.push(ValidationError::new(
                "nesting",
                format!("{place}: {} lies outside the trimmed sheet.", p.key),
            ));
        }
        if p.grain && p.rotated {
            errors.push(ValidationError::new(
                "nesting",
                format!("{place}: {} is rotated against the grain.", p.key),
            ));
        }
    }
    for (i, a) in s.placements.iter().enumerate() {
        for b in &s.placements[i + 1..] {
            let apart = a.x + a.w + s.kerf <= b.x
                || b.x + b.w + s.kerf <= a.x
                || a.y + a.h + s.kerf <= b.y
                || b.y + b.h + s.kerf <= a.y;
            if !apart {
                errors.push(ValidationError::new(
                    "nesting",
                    format!(
                        "{place}: {} and {} overlap or are closer than the kerf.",
                        a.key, b.key
                    ),
                ));
            }
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }

    let mut cuts = Vec::new();
    let refs: Vec<&Placement> = s.placements.iter().collect();
    let region = Rect {
        x: min_x,
        y: min_y,
        w: max_x - min_x,
        h: max_y - min_y,
    };
    if !guillotine(&refs, region, s.kerf, &s.offcuts, &mut cuts) {
        return Err(vec![ValidationError::new(
            "nesting",
            format!("{place}: layout cannot be cut with straight edge-to-edge cuts."),
        )]);
    }
    for (i, c) in cuts.iter_mut().enumerate() {
        c.order = i as u32 + 1;
    }
    Ok(cuts)
}

/// Recursively find a straight cut across the whole region that no part
/// crosses; rips (along the sheet length) are tried before crosscuts. Taking
/// the first valid cut is safe: restricting a guillotine pattern to either side
/// of any valid full-length cut is still a guillotine pattern.
fn guillotine(parts: &[&Placement], region: Rect, kerf: Len, keep: &[Rect], cuts: &mut Vec<Cut>) -> bool {
    if parts.len() <= 1 {
        return true;
    }
    // First look for a cut that leaves every reported offcut whole; only if
    // there is none, accept one through an offcut (it is split afterwards).
    for (pass, axis) in [(0, Axis::Y), (0, Axis::X), (1, Axis::Y), (1, Axis::X)] {
        if pass == 1 && axis == Axis::Y {
            if let Some((cut, rest)) = release_cut(parts, region, kerf, keep) {
                cuts.push(cut);
                return guillotine(parts, rest, kerf, keep, cuts);
            }
        }
        let end = |p: &Placement| {
            if axis == Axis::Y {
                p.y + p.h
            } else {
                p.x + p.w
            }
        };
        let start = |p: &Placement| if axis == Axis::Y { p.y } else { p.x };
        let candidates: BTreeSet<Len> = parts.iter().map(|p| end(p)).collect();
        for at in candidates {
            let before: Vec<&Placement> = parts.iter().copied().filter(|p| end(p) <= at).collect();
            let after: Vec<&Placement> = parts
                .iter()
                .copied()
                .filter(|p| start(p) >= at + kerf)
                .collect();
            if before.is_empty() || after.is_empty() || before.len() + after.len() != parts.len() {
                continue;
            }
            let (from, to) = match axis {
                Axis::Y => (region.x, region.x + region.w),
                Axis::X => (region.y, region.y + region.h),
            };
            if pass == 0 && keep.iter().any(|o| cut_crosses(axis, at, from, to, kerf, o)) {
                continue;
            }
            let (r1, r2, cut) = match axis {
                Axis::Y => (
                    Rect {
                        h: at - region.y,
                        ..region
                    },
                    Rect {
                        y: at + kerf,
                        h: region.y + region.h - at - kerf,
                        ..region
                    },
                    Cut {
                        order: 0,
                        axis,
                        at,
                        from: region.x,
                        to: region.x + region.w,
                    },
                ),
                Axis::X => (
                    Rect {
                        w: at - region.x,
                        ..region
                    },
                    Rect {
                        x: at + kerf,
                        w: region.x + region.w - at - kerf,
                        ..region
                    },
                    Cut {
                        order: 0,
                        axis,
                        at,
                        from: region.y,
                        to: region.y + region.h,
                    },
                ),
            };
            cuts.push(cut);
            return guillotine(&before, r1, kerf, keep, cuts) && guillotine(&after, r2, kerf, keep, cuts);
        }
    }
    false
}

/// A cut along a part edge with every part on one side and a whole offcut on
/// the other: setting the offcut aside first keeps it whole when no cut between
/// the parts can avoid it. Returns the cut and the region left with the parts.
fn release_cut(parts: &[&Placement], region: Rect, kerf: Len, keep: &[Rect]) -> Option<(Cut, Rect)> {
    for axis in [Axis::Y, Axis::X] {
        let (r0, r1, from, to) = match axis {
            Axis::Y => (region.y, region.y + region.h, region.x, region.x + region.w),
            Axis::X => (region.x, region.x + region.w, region.y, region.y + region.h),
        };
        let at = parts.iter().map(|p| if axis == Axis::Y { p.y + p.h } else { p.x + p.w }).max()?;
        if at + kerf >= r1 {
            continue;
        }
        let inside = |o: &Rect| o.x >= region.x && o.y >= region.y && o.x + o.w <= region.x + region.w && o.y + o.h <= region.y + region.h;
        let beyond = |o: &Rect| if axis == Axis::Y { o.y >= at + kerf } else { o.x >= at + kerf };
        if !keep.iter().any(|o| inside(o) && beyond(o)) || keep.iter().any(|o| cut_crosses(axis, at, from, to, kerf, o)) {
            continue;
        }
        let rest = match axis {
            Axis::Y => Rect { h: at - r0, ..region },
            Axis::X => Rect { w: at - r0, ..region },
        };
        return Some((Cut { order: 0, axis, at, from, to }, rest));
    }
    None
}

/// Whether a saw cut (kerf wide, starting at `at`, running from..to) passes through `o`.
pub fn cut_crosses(axis: Axis, at: Len, from: Len, to: Len, kerf: Len, o: &Rect) -> bool {
    let (a0, a1, b0, b1) = match axis {
        Axis::Y => (o.y, o.y + o.h, o.x, o.x + o.w),
        Axis::X => (o.x, o.x + o.w, o.y, o.y + o.h),
    };
    let across = if kerf > 0 { a0 < at + kerf && at < a1 } else { a0 < at && at < a1 };
    across && from < b1 && b0 < to
}

/// The offcuts as they really come off the saw: any offcut a cut passes
/// through is replaced by the pieces either side of it, and pieces smaller
/// than the reusable minimum are dropped.
pub fn offcuts_after_cuts(offcuts: &[Rect], cuts: &[Cut], kerf: Len, min_l: Len, min_w: Len) -> Vec<Rect> {
    let mut out: Vec<Rect> = offcuts.to_vec();
    for c in cuts {
        let mut next = Vec::with_capacity(out.len());
        for o in out {
            if !cut_crosses(c.axis, c.at, c.from, c.to, kerf, &o) {
                next.push(o);
                continue;
            }
            // Work in (a = across the cut, b = along it) and map back.
            let (a0, a1, b0, b1) = match c.axis {
                Axis::Y => (o.y, o.y + o.h, o.x, o.x + o.w),
                Axis::X => (o.x, o.x + o.w, o.y, o.y + o.h),
            };
            let (s0, s1) = (b0.max(c.from), b1.min(c.to));
            let mut pieces = vec![
                (a0, a1, b0, s0),               // beside the cut's start
                (a0, a1, s1, b1),               // beside the cut's end
                (a0, c.at, s0, s1),             // before the kerf
                (c.at + kerf, a1, s0, s1),      // after the kerf
            ];
            pieces.retain(|&(p0, p1, q0, q1)| p1 > p0 && q1 > q0);
            next.extend(pieces.into_iter().map(|(p0, p1, q0, q1)| match c.axis {
                Axis::Y => Rect { x: q0, y: p0, w: q1 - q0, h: p1 - p0 },
                Axis::X => Rect { x: p0, y: q0, w: p1 - p0, h: q1 - q0 },
            }));
        }
        out = next;
    }
    out.retain(|f| f.w.max(f.h) >= min_l && f.w.min(f.h) >= min_w);
    out.sort_by_key(|f| (f.y, f.x));
    out
}
