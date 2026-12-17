//! Cut-list engine: deterministic cabinet decomposition, guillotine sheet
//! nesting, BOM and CSV. No I/O, no clocks, no randomness: the same input and
//! engine version always give the same output.

pub mod bom;
pub mod cabinet;
pub mod csv;
pub mod dxf;
pub mod error;
pub mod nesting;
pub mod types;
pub mod units;

#[cfg(target_arch = "wasm32")]
mod wasm;

use error::{EngineResult, ValidationError};
use types::*;

/// Cabinet → panels → nesting → BOM in one call.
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
    let cabinet = cabinet::build_cabinet(&input.cabinet)?;
    let materials = [
        input.cabinet.carcass_material.clone(),
        input.cabinet.back_material.clone(),
    ];
    let nest = nesting::nest_panels(&cabinet.panels, &materials, &input.nest)?;
    let bom = bom::compute_bom(&input.cabinet, &cabinet, &nest)?;
    Ok(PlanOutput {
        engine_version: ENGINE_VERSION.into(),
        contract_version: CONTRACT_VERSION,
        cabinet,
        nest,
        bom,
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
            let materials = [
                i.plan.cabinet.carcass_material.clone(),
                i.plan.cabinet.back_material.clone(),
            ];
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
