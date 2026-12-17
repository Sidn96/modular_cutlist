use wasm_bindgen::prelude::*;

#[wasm_bindgen(js_name = plan)]
pub fn plan(input: &str) -> String {
    crate::plan_json(input)
}

#[wasm_bindgen(js_name = exportFile)]
pub fn export_file(input: &str) -> String {
    crate::export_json(input)
}

#[wasm_bindgen(js_name = engineVersion)]
pub fn engine_version() -> String {
    crate::types::ENGINE_VERSION.to_string()
}
