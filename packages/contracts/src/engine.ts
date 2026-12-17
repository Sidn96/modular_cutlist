// Mirrors crates/engine/src/types.rs (contract version 1). Field names are camelCase.
import type { Len, Paise } from './units.js';

export const CONTRACT_VERSION = 1;

export interface SheetMaterial {
  id: string;
  name: string;
  thicknessMm: number;
  sheetLengthMm: number;
  sheetWidthMm: number;
  hasGrain: boolean;
  /** Rupees per full sheet. */
  pricePerSheet: number;
}

export type BackType = 'grooved' | 'overlay';

export interface CabinetConfig {
  name: string;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  toeKickHeightMm: number;
  toeKickSetbackMm: number;
  backType: BackType;
  grooveDepthMm: number;
  backSetbackMm: number;
  shelfCount: number;
  shelfFrontSetbackMm: number;
  shelfClearanceMm: number;
  doorCount: number;
  doorGapMm: number;
  edgeBandThicknessMm: number;
  edgeBandDeductFromCut: boolean;
  edgeBandAllowanceMm: number;
  edgeBandPricePerMeter: number;
  carcassMaterial: SheetMaterial;
  backMaterial: SheetMaterial;
}

export interface NestConfig {
  kerfMm: number;
  trimMm: number;
  minOffcutLengthMm: number;
  minOffcutWidthMm: number;
  /** Nesting search depth; omitted = advanced. The server caps it to the plan. */
  level?: NestLevel;
}

export const NEST_LEVELS = ['basic', 'standard', 'advanced'] as const;
export type NestLevel = (typeof NEST_LEVELS)[number];

export interface PlanInput {
  contractVersion: number;
  cabinet: CabinetConfig;
  nest: NestConfig;
}

export type Edge = 'L1' | 'L2' | 'W1' | 'W2';
export type PanelRole = 'side' | 'top' | 'bottom' | 'back' | 'shelf' | 'door' | 'plinth';

export interface Panel {
  id: string;
  name: string;
  role: PanelRole;
  qty: number;
  materialId: string;
  thickness: Len;
  finishedLength: Len;
  finishedWidth: Len;
  cutLength: Len;
  cutWidth: Len;
  grain: 'length' | 'none';
  edges: Edge[];
  machining: string[];
}

export interface AssemblyBox {
  panelId: string;
  role: PanelRole;
  x: Len;
  y: Len;
  z: Len;
  sx: Len;
  sy: Len;
  sz: Len;
}

export interface CabinetResult {
  engineVersion: string;
  panels: Panel[];
  boxes: AssemblyBox[];
  edgeBandLength: Len;
}

export interface Rect {
  x: Len;
  y: Len;
  w: Len;
  h: Len;
}

export interface Placement extends Rect {
  key: string;
  panelId: string;
  label: string;
  rotated: boolean;
  grain: boolean;
}

export interface Cut {
  order: number;
  axis: 'x' | 'y';
  at: Len;
  from: Len;
  to: Len;
}

export interface SheetLayout {
  index: number;
  materialId: string;
  materialName: string;
  sheetLength: Len;
  sheetWidth: Len;
  trim: Len;
  kerf: Len;
  placements: Placement[];
  offcuts: Rect[];
  cuts: Cut[];
  utilization: number;
}

export interface NestResult {
  version: string;
  sheets: SheetLayout[];
}

export interface BomMaterialLine {
  materialId: string;
  name: string;
  thickness: Len;
  sheets: number;
  partCount: number;
  /** Square tenths of a mm. */
  partArea: number;
  /** Basis points (1/100 %). */
  wasteBp: number;
  cost: Paise;
}

export interface Bom {
  materials: BomMaterialLine[];
  edgeBandLength: Len;
  edgeBandCost: Paise;
  totalCost: Paise;
}

export interface PlanOutput {
  engineVersion: string;
  contractVersion: number;
  cabinet: CabinetResult;
  nest: NestResult;
  bom: Bom;
}

export interface ValidationError {
  field: string;
  message: string;
}

export type EngineResult<T> = { ok: true; value: T } | { ok: false; errors: ValidationError[] };

export type ExportFormat = 'cutlist.csv' | 'bom.csv' | 'layout.dxf';
