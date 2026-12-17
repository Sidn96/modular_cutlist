import { CONTRACT_VERSION, type CabinetConfig, type NestConfig, type PlanInput, type SheetMaterial } from './engine.js';

/** Starter catalog for new workspaces. Prices are illustrative, not supplier quotes. */
export const STARTER_MATERIALS: SheetMaterial[] = [
  { id: 'ply-18', name: '18 mm BWP plywood', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: true, pricePerSheet: 3200 },
  { id: 'mdf-18', name: '18 mm MDF', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 2200 },
  { id: 'plb-16', name: '16 mm pre-lam particle board', thicknessMm: 16, sheetLengthMm: 2440, sheetWidthMm: 1830, hasGrain: true, pricePerSheet: 2600 },
  { id: 'ply-8', name: '8 mm plywood', thicknessMm: 8, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 1100 },
  { id: 'mdf-6', name: '6 mm MDF', thicknessMm: 6, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 700 },
];

export const DEFAULT_CABINET: CabinetConfig = {
  name: 'Base cabinet 600',
  widthMm: 600,
  heightMm: 870,
  depthMm: 560,
  toeKickHeightMm: 150,
  toeKickSetbackMm: 50,
  backType: 'grooved',
  grooveDepthMm: 8,
  backSetbackMm: 12,
  shelfCount: 1,
  shelfFrontSetbackMm: 20,
  shelfClearanceMm: 2,
  doorCount: 2,
  doorGapMm: 3,
  edgeBandThicknessMm: 1,
  edgeBandDeductFromCut: true,
  edgeBandAllowanceMm: 50,
  edgeBandPricePerMeter: 12,
  carcassMaterial: STARTER_MATERIALS[0]!,
  backMaterial: STARTER_MATERIALS[3]!,
};

export const DEFAULT_NEST: NestConfig = {
  kerfMm: 4,
  trimMm: 10,
  minOffcutLengthMm: 300,
  minOffcutWidthMm: 100,
};

export const defaultPlanInput = (): PlanInput => ({
  contractVersion: CONTRACT_VERSION,
  cabinet: structuredClone(DEFAULT_CABINET),
  nest: { ...DEFAULT_NEST },
});
