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
  // Added after contract 1 shipped; older saved designs lack them (see normalizePlanInput).
  /** Vertical dividers between top and bottom. */
  partitionCount: number;
  /** Clothes rail in the left bay, which then has no shelves. */
  hangingRail: boolean;
  drawerCount: number;
  /** Each drawer front's height when doors sit below the drawers. */
  drawerFrontHeightMm: number;
  /** Runner space on each side of a drawer box. */
  drawerSideClearanceMm: number;
  hardware: HardwarePrices;
  /** Laminate on the faces; no laminates = bare or pre-laminated board. */
  finish: Finish;
  /** Blind corner unit: width of the fixed front panel (0 = ordinary cabinet). */
  blindWidthMm: number;
  blindSide: BlindSide;
}

export type BlindSide = 'left' | 'right';
export type ExposedSides = 'both' | 'left' | 'right' | 'none';

/**
 * Exterior laminate: front of doors, drawer fronts, blind panels, plinth and
 * fillers, and the outer face of exposed sides. Interior (liner): every other
 * face of the carcass, shelves, partitions and the back of fronts.
 */
export interface Finish {
  exterior: SheetMaterial | null;
  interior: SheetMaterial | null;
  exposedSides: ExposedSides;
  /** Laminate is cut this much larger on each edge, trimmed flush after pressing. */
  overhangMm: number;
}

/** Thicker than this is a board, not a laminate (engine MAX_LAMINATE_THICKNESS_MM). */
export const MAX_LAMINATE_THICKNESS_MM = 3;
export const isLaminate = (m: { thicknessMm: number }) => m.thicknessMm <= MAX_LAMINATE_THICKNESS_MM;

/** Rupees per unit. */
export interface HardwarePrices {
  hinge: number;
  drawerRunnerPair: number;
  handle: number;
  shelfSupport: number;
  hangingRailPerMeter: number;
}

export type HardwareKind = 'hinge' | 'drawerRunner' | 'handle' | 'shelfSupport' | 'hangingRail';

export interface HardwareLine {
  kind: HardwareKind;
  name: string;
  spec: string;
  qty: number;
  unit: 'pcs' | 'pairs';
  unitCost: Paise;
  cost: Paise;
}

export interface NestConfig {
  kerfMm: number;
  trimMm: number;
  minOffcutLengthMm: number;
  minOffcutWidthMm: number;
  /** Nesting search depth; omitted = advanced. The server caps it to the plan. */
  level?: NestLevel;
  /** Offcuts in stock to cut from before new sheets; length runs along the grain. */
  stockOffcuts?: StockOffcut[];
}

export interface StockOffcut {
  id: string;
  materialId: string;
  lengthMm: number;
  widthMm: number;
}

/** Most stock offcuts one plan may draw from (engine MAX_STOCK_OFFCUTS). */
export const MAX_STOCK_OFFCUTS = 200;

export const NEST_LEVELS = ['basic', 'standard', 'advanced'] as const;
export type NestLevel = (typeof NEST_LEVELS)[number];

export interface PlanInput {
  contractVersion: number;
  cabinet: CabinetConfig;
  nest: NestConfig;
  /** More cabinets in the same project, nested together with `cabinet`. */
  extraCabinets?: CabinetConfig[];
  /** Cabinets along the walls of a room; absent or null = side by side. */
  layout?: RoomLayout | null;
}

export type WallSide = 'back' | 'left' | 'right';

/** Measured on site; recorded for the designer, not used to move cabinets. */
export interface Opening {
  kind: string;
  fromLeftMm: number;
  widthMm: number;
  fromFloorMm: number;
  heightMm: number;
}

export interface Wall {
  name: string;
  side: WallSide;
  lengthMm: number;
  heightMm: number;
  openings: Opening[];
}

/** Which wall a cabinet goes on, and how high its bottom sits (0 = floor). */
export interface CabinetPlacement {
  wall: number;
  elevationMm: number;
}

/** Straight (back), L (back + one side) or U (left, back, right). Runs start at the back corners. */
export interface RoomLayout {
  walls: Wall[];
  /** One per cabinet, in project order. */
  placements: CabinetPlacement[];
  maxFillerMm: number;
  /** Rupees per running metre of countertop on base runs. */
  countertopPricePerMeter: number;
}

export interface RunResult {
  wall: number;
  wallName: string;
  upper: boolean;
  cabinets: number[];
  start: Len;
  available: Len;
  used: Len;
  filler: Len;
  open: Len;
}

export interface LayoutResult {
  runs: RunResult[];
  countertopLength: Len;
}

/** A project holds at most this many cabinets (engine MAX_CABINETS). */
export const MAX_CABINETS = 50;

export type Edge = 'L1' | 'L2' | 'W1' | 'W2';
export type PanelRole =
  | 'side' | 'top' | 'bottom' | 'back' | 'shelf' | 'door' | 'plinth'
  | 'partition' | 'drawerFront' | 'drawerSide' | 'drawerEnd' | 'drawerBottom'
  | 'laminate' | 'blindPanel' | 'filler';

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
  hardware: HardwareLine[];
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
  /** Set when the layout is cut from a stock offcut, not a new sheet. */
  offcutId?: string;
}

export interface NestResult {
  version: string;
  sheets: SheetLayout[];
  /** New sheets avoided per material by cutting from stock offcuts (absent when none). */
  sheetsSaved?: { materialId: string; sheets: number }[];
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
  /** New sheets only. */
  cost: Paise;
  offcutsUsed: number;
  /** New sheets avoided by cutting from stock offcuts. */
  sheetsSaved: number;
  /** Share of the sheet price the used offcuts represent (money saved). */
  offcutValue: Paise;
}

export interface Bom {
  materials: BomMaterialLine[];
  edgeBandLength: Len;
  edgeBandCost: Paise;
  /** Sheet goods and edge banding. */
  totalCost: Paise;
  hardware: HardwareLine[];
  hardwareCost: Paise;
  countertopLength: Len;
  countertopCost: Paise;
  /** Value of stock offcuts used instead of new sheets; not part of the totals. */
  offcutValue: Paise;
  /** totalCost + hardwareCost + countertopCost. */
  grandTotal: Paise;
}

export interface PlanOutput {
  engineVersion: string;
  contractVersion: number;
  cabinet: CabinetResult;
  nest: NestResult;
  bom: Bom;
  layout?: LayoutResult;
}

export interface ValidationError {
  field: string;
  message: string;
}

export type EngineResult<T> = { ok: true; value: T } | { ok: false; errors: ValidationError[] };

export type ExportFormat = 'cutlist.csv' | 'bom.csv' | 'layout.dxf';

/** Every cabinet in the project, in order: `cabinet` first. */
export const cabinetsOf = (input: PlanInput): CabinetConfig[] => [input.cabinet, ...(input.extraCabinets ?? [])];

/** Distinct sheet materials used by the project, first use wins. */
export function projectMaterials(input: PlanInput): SheetMaterial[] {
  const out: SheetMaterial[] = [];
  for (const c of cabinetsOf(input)) {
    const used = [c.carcassMaterial, c.backMaterial, c.finish?.exterior, c.finish?.interior];
    for (const m of used) if (m && !out.some((x) => x.id === m.id)) out.push(m);
  }
  return out;
}

/** Engine error field for cabinet `index` in a project of `count` cabinets. */
export const cabinetErrorField = (index: number, count: number, field: string): string =>
  count > 1 ? `cabinets.${index}.${field}` : field;
