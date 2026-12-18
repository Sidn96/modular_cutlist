//! Cut-list engine: deterministic cabinet decomposition, guillotine sheet
//! nesting, BOM and CSV. No I/O, no clocks, no randomness: the same input and
//! engine version always give the same output.

pub mod bom;
pub mod cabinet;
pub mod csv;
pub mod dxf;
pub mod error;
pub mod layout;
pub mod nesting;
pub mod types;
pub mod units;

#[cfg(target_arch = "wasm32")]
mod wasm;

use error::{EngineResult, ValidationError};
use types::*;

/// A project holds at most this many cabinets.
pub const MAX_CABINETS: usize = 50;

/// All sheet materials the cabinets use, one entry per id. Two cabinets that
/// use the same id with different properties are an error: the nesting would
/// otherwise cut both from one sheet type.
pub fn project_materials(input: &PlanInput) -> EngineResult<Vec<SheetMaterial>> {
    let mut out: Vec<SheetMaterial> = Vec::new();
    for c in input.cabinets() {
        let finishes = [&c.finish.exterior, &c.finish.interior];
        let used = [Some(&c.carcass_material), Some(&c.back_material)]
            .into_iter()
            .chain(finishes.into_iter().map(|f| f.as_ref()))
            .flatten();
        for m in used {
            match out.iter().find(|x| x.id == m.id) {
                Some(x) if x != m => {
                    return Err(vec![ValidationError::new(
                        "material",
                        format!(
                            "Material \"{}\" has different sizes or prices in different cabinets: pick it again from the catalog.",
                            m.id
                        ),
                    )])
                }
                Some(_) => {}
                None => out.push(m.clone()),
            }
        }
    }
    Ok(out)
}

/// Cabinets → panels → nesting → BOM in one call. With more than one cabinet,
/// error fields read `cabinets.<index>.<field>` and messages name the cabinet.
pub fn plan(input: &PlanInput) -> EngineResult<PlanOutput> {
    if input.contract_version != CONTRACT_VERSION {
        return Err(vec![ValidationError::new(
            "contractVersion",
            format!(
                "Unsupported contract version {} (engine speaks {CONTRACT_VERSION}).",
                input.contract_version
            ),
        )]);
    }
    let configs: Vec<&CabinetConfig> = input.cabinets().collect();
    if configs.len() > MAX_CABINETS {
        return Err(vec![ValidationError::new(
            "extraCabinets",
            format!("A project can hold at most {MAX_CABINETS} cabinets."),
        )]);
    }
    let multi = configs.len() > 1;
    let mut errors = Vec::new();
    let mut results = Vec::new();
    for (i, c) in configs.iter().enumerate() {
        match cabinet::build_cabinet(c) {
            Ok(r) => results.push(r),
            Err(es) if multi => errors.extend(es.into_iter().map(|e| {
                ValidationError::new(
                    format!("cabinets.{i}.{}", e.field),
                    format!("Cabinet {} ({}): {}", i + 1, c.name, e.message),
                )
            })),
            Err(es) => errors.extend(es),
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    let materials = project_materials(input)?;
    // Edge band is priced per cabinet, each at its own rate.
    let edge_band_cost = results
        .iter()
        .zip(&configs)
        .map(|(r, c)| bom::edge_band_cost(r.edge_band_length, c.edge_band_price_per_meter))
        .sum();
    let room = match &input.layout {
        Some(l) => Some(layout::plan_layout(l, &configs)?),
        None => None,
    };
    let mut cabinet = cabinet::combine(results, &configs, room.as_ref().map(|r| &r.poses[..]));
    let mut countertop = (0, 0);
    if let (Some(r), Some(l)) = (&room, &input.layout) {
        cabinet.panels.extend(r.panels.iter().cloned());
        cabinet.boxes.extend(r.boxes.iter().cloned());
        let len = r.result.countertop_length;
        countertop = (
            len,
            layout::countertop_cost(len, l.countertop_price_per_meter),
        );
    }
    let nest = nesting::nest_panels(&cabinet.panels, &materials, &input.nest)?;
    let bom = bom::compute_bom(&materials, &cabinet, &nest, edge_band_cost, countertop)?;
    Ok(PlanOutput {
        engine_version: ENGINE_VERSION.into(),
        contract_version: CONTRACT_VERSION,
        cabinet,
        nest,
        bom,
        layout: room.map(|r| r.result),
    })
}

/// JSON in, JSON out: `{ ok: true, value }` or `{ ok: false, errors }`.
pub fn plan_json(input: &str) -> String {
    let result = serde_json::from_str::<PlanInput>(input)
        .map_err(|e| vec![ValidationError::new("input", format!("Invalid input: {e}"))])
        .and_then(|i| plan(&i));
    serde_json::to_string(&error::Envelope::from(result)).expect("output always serialises")
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportInput {
    plan: PlanInput,
    format: String,
}

/// Build an export file (`cutlist.csv`, `bom.csv`, `layout.dxf`) from plan inputs.
pub fn export_json(input: &str) -> String {
    let result: EngineResult<String> = serde_json::from_str::<ExportInput>(input)
        .map_err(|e| vec![ValidationError::new("input", format!("Invalid input: {e}"))])
        .and_then(|i| {
            let out = plan(&i.plan)?;
            let materials = project_materials(&i.plan)?;
            match i.format.as_str() {
                "cutlist.csv" => Ok(csv::cut_list_csv(&out.cabinet.panels, &materials)),
                "bom.csv" => Ok(csv::bom_csv(&out.bom)),
                "layout.dxf" => Ok(dxf::nest_dxf(&out.nest)),
                other => Err(vec![ValidationError::new(
                    "format",
                    format!("Unknown export format \"{other}\"."),
                )]),
            }
        });
    serde_json::to_string(&error::Envelope::from(result)).expect("output always serialises")
}
