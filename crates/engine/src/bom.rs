//! Bill of materials and cost, in integer paise.

use crate::error::{EngineResult, ValidationError};
use crate::types::*;
use crate::units::{mm, rupees, Len};

pub fn compute_bom(
    config: &CabinetConfig,
    cabinet: &CabinetResult,
    nest: &NestResult,
) -> EngineResult<Bom> {
    let catalog = [&config.carcass_material, &config.back_material];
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
        let sheets = nest.sheets.iter().filter(|s| s.material_id == id).count() as i64;
        let part_area: i64 = panels
            .iter()
            .map(|p| p.cut_length * p.cut_width * p.qty)
            .sum();
        let sheet_area = mm(m.sheet_length_mm) * mm(m.sheet_width_mm) * sheets;
        let waste_bp = if sheet_area > 0 {
            10_000 - (part_area * 10_000) / sheet_area
        } else {
            0
        };
        materials.push(BomMaterialLine {
            material_id: id.to_string(),
            name: m.name.clone(),
            thickness: mm(m.thickness_mm),
            sheets,
            part_count: panels.iter().map(|p| p.qty).sum(),
            part_area,
            waste_bp,
            cost: sheets * rupees(m.price_per_sheet),
        });
    }

    let edge_band_length: Len = cabinet.edge_band_length;
    // length is in 0.1 mm; price per metre in paise -> cost = len / 10_000 * price, rounded half up.
    let price = rupees(config.edge_band_price_per_meter);
    let edge_band_cost = (edge_band_length * price + 5_000) / 10_000;
    let total_cost = materials.iter().map(|m| m.cost).sum::<i64>() + edge_band_cost;
    Ok(Bom {
        materials,
        edge_band_length,
        edge_band_cost,
        total_cost,
    })
}
