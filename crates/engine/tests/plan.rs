mod common;

use common::*;
use panelura_engine::types::*;
use panelura_engine::{export_json, plan, plan_json};

fn input() -> PlanInput {
    PlanInput {
        contract_version: CONTRACT_VERSION,
        cabinet: cabinet(),
        nest: nest_cfg(),
        extra_cabinets: vec![],
        layout: None,
    }
}

#[test]
fn bom_for_reference_cabinet() {
    let out = plan(&input()).unwrap();
    let lines: Vec<(&str, i64, i64)> = out
        .bom
        .materials
        .iter()
        .map(|m| (m.material_id.as_str(), m.sheets, m.cost))
        .collect();
    assert_eq!(lines, [("ply-18", 2, 640_000), ("ply-8", 1, 110_000)]);
    // 7.836 m x 12 rupees = 94.032 -> 9403 paise
    assert_eq!(out.bom.edge_band_cost, 9_403);
    assert_eq!(out.bom.total_cost, 640_000 + 110_000 + 9_403);
}

#[test]
fn json_round_trip_matches_typed_call() {
    let json = serde_json::to_string(&input()).unwrap();
    let out: serde_json::Value = serde_json::from_str(&plan_json(&json)).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["value"]["bom"]["totalCost"], 759_403);
    assert_eq!(out["value"]["cabinet"]["panels"][0]["cutWidth"], 5590);
}

#[test]
fn rejects_wrong_contract_version() {
    let mut i = input();
    i.contract_version = 99;
    assert_eq!(plan(&i).unwrap_err()[0].field, "contractVersion");
}

#[test]
fn malformed_json_is_an_error_not_a_panic() {
    let out: serde_json::Value = serde_json::from_str(&plan_json("{\"nope\":1}")).unwrap();
    assert_eq!(out["ok"], false);
    assert_eq!(out["errors"][0]["field"], "input");
}

#[test]
fn cut_list_csv_export() {
    let req = serde_json::json!({ "plan": input(), "format": "cutlist.csv" }).to_string();
    let out: serde_json::Value = serde_json::from_str(&export_json(&req)).unwrap();
    let csv = out["value"].as_str().unwrap();
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines[0], "Part ID,Part,Qty,Material,Thickness (mm),Finished length (mm),Finished width (mm),Cut length (mm),Cut width (mm),Grain,Edge banding,Machining");
    assert_eq!(lines[1], "P01,Side,2,18 mm BWP plywood,18,720,560,720,559,Along length,L1,\"Groove 8.5 wide x 8 deep, 12 from rear edge\"");
    assert_eq!(lines.len(), 8);
}

#[test]
fn bom_csv_export() {
    let req = serde_json::json!({ "plan": input(), "format": "bom.csv" }).to_string();
    let out: serde_json::Value = serde_json::from_str(&export_json(&req)).unwrap();
    let csv = out["value"].as_str().unwrap();
    // Sheet goods unchanged; hardware is listed and costed separately.
    assert!(csv.contains("Sheet goods and banding,,,7594.03\n"));
    assert!(
        csv.contains("Concealed hinge (35 mm cup full overlay)")
            || csv.contains("\"Concealed hinge (35 mm cup, full overlay)\",4,pcs,320.00\n")
    );
    assert!(csv.contains("Handle,2,pcs,120.00\n"));
    assert!(csv.contains("Shelf pin (5 mm),4,pcs,8.00\n"));
    assert!(csv.contains("Hardware,,,448.00\n"));
    assert!(csv.ends_with("Grand total,,,8042.03\n"));
}
