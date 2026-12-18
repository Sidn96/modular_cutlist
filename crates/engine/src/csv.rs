//! Machine-readable CSV exports.

use crate::types::*;
use crate::units::fmt_mm;

fn cell(v: &str) -> String {
    if v.contains([',', '"', '\n']) {
        format!("\"{}\"", v.replace('"', "\"\""))
    } else {
        v.to_string()
    }
}

fn to_csv(rows: &[Vec<String>]) -> String {
    let mut out = String::new();
    for r in rows {
        out.push_str(&r.iter().map(|c| cell(c)).collect::<Vec<_>>().join(","));
        out.push('\n');
    }
    out
}

pub fn fmt_paise(p: i64) -> String {
    format!("{}.{:02}", p / 100, p % 100)
}

pub fn cut_list_csv(panels: &[Panel], materials: &[SheetMaterial]) -> String {
    let mut rows = vec![[
        "Part ID",
        "Part",
        "Qty",
        "Material",
        "Thickness (mm)",
        "Finished length (mm)",
        "Finished width (mm)",
        "Cut length (mm)",
        "Cut width (mm)",
        "Grain",
        "Edge banding",
        "Machining",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect::<Vec<_>>()];
    for p in panels {
        let material = materials
            .iter()
            .find(|m| m.id == p.material_id)
            .map_or(p.material_id.clone(), |m| m.name.clone());
        rows.push(vec![
            p.id.clone(),
            p.name.clone(),
            p.qty.to_string(),
            material,
            fmt_mm(p.thickness),
            fmt_mm(p.finished_length),
            fmt_mm(p.finished_width),
            fmt_mm(p.cut_length),
            fmt_mm(p.cut_width),
            if p.grain == Grain::Length {
                "Along length"
            } else {
                "None"
            }
            .into(),
            p.edges
                .iter()
                .map(|e| format!("{e:?}"))
                .collect::<Vec<_>>()
                .join(" "),
            p.machining.join("; "),
        ]);
    }
    to_csv(&rows)
}

pub fn bom_csv(bom: &Bom) -> String {
    let mut rows = vec![vec![
        "Item".into(),
        "Quantity".into(),
        "Unit".into(),
        "Cost (INR)".into(),
    ]];
    for m in &bom.materials {
        rows.push(vec![
            format!("{} ({} mm)", m.name, fmt_mm(m.thickness)),
            m.sheets.to_string(),
            "sheets".into(),
            fmt_paise(m.cost),
        ]);
    }
    rows.push(vec![
        "Edge banding".into(),
        format!("{:.2}", bom.edge_band_length as f64 / 10_000.0),
        "m".into(),
        fmt_paise(bom.edge_band_cost),
    ]);
    rows.push(vec![
        "Sheet goods and banding".into(),
        String::new(),
        String::new(),
        fmt_paise(bom.total_cost),
    ]);
    for h in &bom.hardware {
        let name = if h.spec.is_empty() {
            h.name.clone()
        } else {
            format!("{} ({})", h.name, h.spec)
        };
        rows.push(vec![
            name,
            h.qty.to_string(),
            h.unit.clone(),
            fmt_paise(h.cost),
        ]);
    }
    rows.push(vec![
        "Hardware".into(),
        String::new(),
        String::new(),
        fmt_paise(bom.hardware_cost),
    ]);
    if bom.countertop_length > 0 {
        rows.push(vec![
            "Countertop".into(),
            format!("{:.2}", bom.countertop_length as f64 / 10_000.0),
            "m".into(),
            fmt_paise(bom.countertop_cost),
        ]);
    }
    rows.push(vec![
        "Grand total".into(),
        String::new(),
        String::new(),
        fmt_paise(bom.grand_total),
    ]);
    if bom.offcut_value > 0 {
        rows.push(vec![
            "Saved by cutting from stock offcuts (already out of the total)".into(),
            bom.materials
                .iter()
                .map(|m| m.sheets_saved)
                .sum::<i64>()
                .to_string(),
            "sheets".into(),
            fmt_paise(bom.offcut_value),
        ]);
    }
    to_csv(&rows)
}
