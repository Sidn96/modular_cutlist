//! Versioned input/output contract. JSON field names are camelCase and match
//! the TypeScript types in `packages/contracts`.

use crate::units::{Len, Paise};
use serde::{Deserialize, Serialize};

pub const CONTRACT_VERSION: u32 = 1;
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetMaterial {
    pub id: String,
    pub name: String,
    pub thickness_mm: f64,
    /// Sheet length runs along the grain when the board has grain.
    pub sheet_length_mm: f64,
    pub sheet_width_mm: f64,
    pub has_grain: bool,
    /// Price per full sheet in rupees.
    pub price_per_sheet: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BackType {
    /// Back slides into grooves cut in sides, top and bottom.
    Grooved,
    /// Back is fixed onto the rear edges of the carcass.
    Overlay,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CabinetConfig {
    pub name: String,
    /// Overall outside dimensions, toe kick included in the height.
    pub width_mm: f64,
    pub height_mm: f64,
    pub depth_mm: f64,
    pub toe_kick_height_mm: f64,
    pub toe_kick_setback_mm: f64,

    pub back_type: BackType,
    pub groove_depth_mm: f64,
    /// Distance from the rear edge of the carcass to the groove.
    pub back_setback_mm: f64,

    pub shelf_count: f64,
    pub shelf_front_setback_mm: f64,
    /// Total side-to-side clearance so adjustable shelves drop in.
    pub shelf_clearance_mm: f64,

    pub door_count: f64,
    /// Gap between neighbouring doors; half of it is left at each outer edge.
    pub door_gap_mm: f64,

    pub edge_band_thickness_mm: f64,
    /// true: finished size includes the band, so it is taken off the cut size.
    pub edge_band_deduct_from_cut: bool,
    /// Extra band length per edge for trimming overhang.
    pub edge_band_allowance_mm: f64,
    pub edge_band_price_per_meter: f64,

    pub carcass_material: SheetMaterial,
    pub back_material: SheetMaterial,

    // Fields below were added after contract 1 shipped. Missing in older saved
    // designs = the defaults, which reproduce the original base cabinet.
    /// Vertical dividers between top and bottom, splitting the interior into bays.
    #[serde(default)]
    pub partition_count: f64,
    /// Clothes rail in the left bay (which then has no shelves).
    #[serde(default)]
    pub hanging_rail: bool,
    #[serde(default)]
    pub drawer_count: f64,
    /// Height of each drawer front when doors sit below the drawers. Ignored
    /// for a full drawer stack (no doors), where fronts share the height.
    #[serde(default = "default_drawer_front_height")]
    pub drawer_front_height_mm: f64,
    /// Space for the runner on each side of a drawer box.
    #[serde(default = "default_runner_clearance")]
    pub drawer_side_clearance_mm: f64,
    #[serde(default)]
    pub hardware: HardwarePrices,
}

fn default_drawer_front_height() -> f64 {
    150.0
}
fn default_runner_clearance() -> f64 {
    12.5
}

/// Unit prices in rupees. Defaults are illustrative, not supplier quotes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HardwarePrices {
    pub hinge: f64,
    pub drawer_runner_pair: f64,
    pub handle: f64,
    pub shelf_support: f64,
    pub hanging_rail_per_meter: f64,
}

impl Default for HardwarePrices {
    fn default() -> Self {
        Self {
            hinge: 80.0,
            drawer_runner_pair: 350.0,
            handle: 60.0,
            shelf_support: 2.0,
            hanging_rail_per_meter: 150.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HardwareKind {
    Hinge,
    DrawerRunner,
    Handle,
    ShelfSupport,
    HangingRail,
}

/// Bought-in hardware for the design. `spec` separates sizes of one kind
/// (runner length, rail length).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareLine {
    pub kind: HardwareKind,
    pub name: String,
    pub spec: String,
    pub qty: i64,
    /// "pcs" or "pairs".
    pub unit: String,
    pub unit_cost: Paise,
    pub cost: Paise,
}

/// L edges run along the panel length (banding them changes the width);
/// W edges run along the width (banding them changes the length).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Edge {
    L1,
    L2,
    W1,
    W2,
}

impl Edge {
    pub fn is_long(self) -> bool {
        matches!(self, Edge::L1 | Edge::L2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PanelRole {
    Side,
    Top,
    Bottom,
    Back,
    Shelf,
    Door,
    Plinth,
    Partition,
    DrawerFront,
    DrawerSide,
    /// Front and back of the drawer box, between the drawer sides.
    DrawerEnd,
    DrawerBottom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Grain {
    /// Grain must run along the panel length.
    Length,
    None,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Panel {
    pub id: String,
    pub name: String,
    pub role: PanelRole,
    pub qty: i64,
    pub material_id: String,
    pub thickness: Len,
    pub finished_length: Len,
    pub finished_width: Len,
    pub cut_length: Len,
    pub cut_width: Len,
    pub grain: Grain,
    pub edges: Vec<Edge>,
    pub machining: Vec<String>,
}

/// One physical panel in the assembly. x = width (left to right),
/// y = height (floor up), z = depth (back to front); (x, y, z) is the minimum corner.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssemblyBox {
    pub panel_id: String,
    pub role: PanelRole,
    pub x: Len,
    pub y: Len,
    pub z: Len,
    pub sx: Len,
    pub sy: Len,
    pub sz: Len,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CabinetResult {
    pub engine_version: String,
    pub panels: Vec<Panel>,
    pub boxes: Vec<AssemblyBox>,
    pub edge_band_length: Len,
    pub hardware: Vec<HardwareLine>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NestConfig {
    pub kerf_mm: f64,
    pub trim_mm: f64,
    pub min_offcut_length_mm: f64,
    pub min_offcut_width_mm: f64,
    /// How many packing strategies to try. Missing in older saved designs = advanced.
    #[serde(default)]
    pub level: NestLevel,
}

/// Nesting search depth. Every level produces valid guillotine layouts; higher
/// levels try more strategies and can use fewer sheets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NestLevel {
    /// 1 strategy: largest-area-first, best short side fit, shorter-leftover split.
    Basic,
    /// 6 strategies: largest-area-first with every fit and split rule.
    Standard,
    /// 30 strategies: every sort, fit and split rule.
    #[default]
    Advanced,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rect {
    pub x: Len,
    pub y: Len,
    pub w: Len,
    pub h: Len,
}

/// A part on a sheet. x runs along the sheet length (and its grain).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    pub key: String,
    pub panel_id: String,
    pub label: String,
    pub x: Len,
    pub y: Len,
    pub w: Len,
    pub h: Len,
    pub rotated: bool,
    pub grain: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Axis {
    /// A line x = at (crosscut).
    X,
    /// A line y = at (rip).
    Y,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cut {
    pub order: u32,
    pub axis: Axis,
    pub at: Len,
    pub from: Len,
    pub to: Len,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetLayout {
    pub index: u32,
    pub material_id: String,
    pub material_name: String,
    pub sheet_length: Len,
    pub sheet_width: Len,
    pub trim: Len,
    pub kerf: Len,
    pub placements: Vec<Placement>,
    pub offcuts: Vec<Rect>,
    pub cuts: Vec<Cut>,
    /// Part area / usable (trimmed) sheet area, 0..1. Display only.
    pub utilization: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NestResult {
    pub version: String,
    pub sheets: Vec<SheetLayout>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BomMaterialLine {
    pub material_id: String,
    pub name: String,
    pub thickness: Len,
    pub sheets: i64,
    pub part_count: i64,
    /// Sum of part areas in square tenths of a mm.
    pub part_area: i64,
    /// Share of bought sheet area not in parts, in basis points (1/100 %).
    pub waste_bp: i64,
    pub cost: Paise,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bom {
    pub materials: Vec<BomMaterialLine>,
    pub edge_band_length: Len,
    pub edge_band_cost: Paise,
    /// Sheet goods and edge banding.
    pub total_cost: Paise,
    pub hardware: Vec<HardwareLine>,
    pub hardware_cost: Paise,
    /// total_cost + hardware_cost.
    pub grand_total: Paise,
}

/// Everything derived from one cabinet + cutting setup, in one call.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanInput {
    pub contract_version: u32,
    pub cabinet: CabinetConfig,
    pub nest: NestConfig,
    /// More cabinets in the same project, planned and nested together with
    /// `cabinet`. Missing in older saved designs = none.
    #[serde(default)]
    pub extra_cabinets: Vec<CabinetConfig>,
}

impl PlanInput {
    pub fn cabinets(&self) -> impl Iterator<Item = &CabinetConfig> {
        std::iter::once(&self.cabinet).chain(self.extra_cabinets.iter())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanOutput {
    pub engine_version: String,
    pub contract_version: u32,
    pub cabinet: CabinetResult,
    pub nest: NestResult,
    pub bom: Bom,
}
