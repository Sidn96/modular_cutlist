//! Bill of materials and cost, in integer paise.

use crate::error::{EngineResult, ValidationError};
use crate::types::*;
use crate::units::{mm, rupees, Len, Paise};

/// Band length in 0.1 mm at a price per metre in rupees -> paise, rounded half up.
pub fn edge_band_cost(length: Len, price_per_meter: f64) -> Paise {
    (length * rupees(price_per_meter) + 5_000) / 10_000
}

pub fn compute_bom(
    catalog: &[SheetMaterial],
    cabinet: &CabinetResult,
    nest: &NestResult,
    edge_band_cost: Paise,
    (countertop_length, countertop_cost): (Len, Paise),
) -> EngineResult<Bom> {
    let mut ids: Vec<&str> = cabinet
        .panels
        .iter()
        .map(|p| p.material_id.as_str())
        .collect();
    ids.sort_unstable();
    ids.dedup();

    let mut materials = Vec::new();
    for id in ids {
        let m = catalog.iter().find(|m| m.id == id).ok_or_else(|| {
            vec![ValidationError::new(
                "material",
                format!("Material {id} missing from catalog."),
            )]
        })?;
        let panels: Vec<&Panel> = cabinet
            .panels
            .iter()
            .filter(|p| p.material_id == id)
            .collect();
        let layouts = || nest.sheets.iter().filter(|s| s.material_id == id);
        let sheets = layouts().filter(|s| s.offcut_id.is_none()).count() as i64;
        let offcut_area: i64 = layouts()
            .filter(|s| s.offcut_id.is_some())
            .map(|s| s.sheet_length * s.sheet_width)
            .sum();
        let offcuts_used = layouts().filter(|s| s.offcut_id.is_some()).count() as i64;
        let part_area: i64 = panels
            .iter()
            .map(|p| p.cut_length * p.cut_width * p.qty)
            .sum();
        let full_area = mm(m.sheet_length_mm) * mm(m.sheet_width_mm);
        let sheet_area = full_area * sheets + offcut_area;
        let waste_bp = if sheet_area > 0 {
            10_000 - (part_area * 10_000) / sheet_area
        } else {
            0
        };
        // Money saved is the new sheets the offcuts avoided, at the sheet price.
        let sheets_saved = nest
            .sheets_saved
            .iter()
            .filter(|x| x.material_id == id)
            .map(|x| x.sheets as i64)
            .sum::<i64>();
        let offcut_value = sheets_saved * rupees(m.price_per_sheet);
        materials.push(BomMaterialLine {
            material_id: id.to_string(),
            name: m.name.clone(),
            thickness: mm(m.thickness_mm),
            sheets,
            part_count: panels.iter().map(|p| p.qty).sum(),
            part_area,
            waste_bp,
            cost: sheets * rupees(m.price_per_sheet),
            offcuts_used,
            sheets_saved,
            offcut_value,
        });
    }

    let edge_band_length: Len = cabinet.edge_band_length;
    let total_cost = materials.iter().map(|m| m.cost).sum::<i64>() + edge_band_cost;
    let hardware = cabinet.hardware.clone();
    let hardware_cost: Paise = hardware.iter().map(|h| h.cost).sum();
    let offcut_value = materials.iter().map(|m| m.offcut_value).sum();
    Ok(Bom {
        materials,
        edge_band_length,
        edge_band_cost,
        total_cost,
        hardware,
        hardware_cost,
        countertop_length,
        countertop_cost,
        offcut_value,
        grand_total: total_cost + hardware_cost + countertop_cost,
    })
}
