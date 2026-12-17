import { CONTRACT_VERSION, type CabinetConfig, type HardwarePrices, type NestConfig, type PlanInput, type SheetMaterial } from './engine.js';

/** Starter catalog for new workspaces. Prices are illustrative, not supplier quotes. */
export const STARTER_MATERIALS: SheetMaterial[] = [
  { id: 'ply-18', name: '18 mm BWP plywood', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: true, pricePerSheet: 3200 },
  { id: 'mdf-18', name: '18 mm MDF', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 2200 },
  { id: 'plb-16', name: '16 mm pre-lam particle board', thicknessMm: 16, sheetLengthMm: 2440, sheetWidthMm: 1830, hasGrain: true, pricePerSheet: 2600 },
  { id: 'ply-8', name: '8 mm plywood', thicknessMm: 8, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 1100 },
  { id: 'mdf-6', name: '6 mm MDF', thicknessMm: 6, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 700 },
];

/** Illustrative unit prices in rupees, not supplier quotes. Matches the engine defaults. */
export const DEFAULT_HARDWARE: HardwarePrices = {
  hinge: 80,
  drawerRunnerPair: 350,
  handle: 60,
  shelfSupport: 2,
  hangingRailPerMeter: 150,
};

/** Values for fields added after contract 1, as the engine defaults them. */
export const CABINET_FIELD_DEFAULTS = {
  partitionCount: 0,
  hangingRail: false,
  drawerCount: 0,
  drawerFrontHeightMm: 150,
  drawerSideClearanceMm: 12.5,
} as const;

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
  ...CABINET_FIELD_DEFAULTS,
  hardware: { ...DEFAULT_HARDWARE },
};

export type CabinetPresetId = 'base' | 'baseDrawer' | 'drawerStack' | 'wall' | 'tall' | 'wardrobe';

type Shape = Omit<CabinetConfig, 'carcassMaterial' | 'backMaterial' | 'hardware' | 'edgeBandThicknessMm' | 'edgeBandDeductFromCut' | 'edgeBandAllowanceMm' | 'edgeBandPricePerMeter' | 'backType' | 'grooveDepthMm' | 'backSetbackMm' | 'shelfFrontSetbackMm' | 'shelfClearanceMm' | 'doorGapMm' | 'drawerSideClearanceMm'>;

/** Starting points for common Indian modular furniture. Sizes are typical, not standards. */
export const CABINET_PRESETS: { id: CabinetPresetId; label: string; shape: Shape }[] = [
  { id: 'base', label: 'Base cabinet (kitchen)', shape: { name: 'Base cabinet 600', widthMm: 600, heightMm: 870, depthMm: 560, toeKickHeightMm: 150, toeKickSetbackMm: 50, shelfCount: 1, doorCount: 2, partitionCount: 0, hangingRail: false, drawerCount: 0, drawerFrontHeightMm: 150 } },
  { id: 'baseDrawer', label: 'Base cabinet with drawer', shape: { name: 'Base with drawer 600', widthMm: 600, heightMm: 870, depthMm: 560, toeKickHeightMm: 150, toeKickSetbackMm: 50, shelfCount: 1, doorCount: 2, partitionCount: 0, hangingRail: false, drawerCount: 1, drawerFrontHeightMm: 150 } },
  { id: 'drawerStack', label: 'Drawer unit', shape: { name: 'Drawer unit 600', widthMm: 600, heightMm: 870, depthMm: 560, toeKickHeightMm: 150, toeKickSetbackMm: 50, shelfCount: 0, doorCount: 0, partitionCount: 0, hangingRail: false, drawerCount: 4, drawerFrontHeightMm: 150 } },
  { id: 'wall', label: 'Wall cabinet', shape: { name: 'Wall cabinet 800', widthMm: 800, heightMm: 720, depthMm: 320, toeKickHeightMm: 0, toeKickSetbackMm: 0, shelfCount: 2, doorCount: 2, partitionCount: 0, hangingRail: false, drawerCount: 0, drawerFrontHeightMm: 150 } },
  { id: 'tall', label: 'Tall unit (pantry)', shape: { name: 'Tall unit 600', widthMm: 600, heightMm: 2100, depthMm: 560, toeKickHeightMm: 100, toeKickSetbackMm: 50, shelfCount: 5, doorCount: 2, partitionCount: 0, hangingRail: false, drawerCount: 0, drawerFrontHeightMm: 150 } },
  { id: 'wardrobe', label: 'Wardrobe (3 door)', shape: { name: 'Wardrobe 1800', widthMm: 1800, heightMm: 2100, depthMm: 600, toeKickHeightMm: 100, toeKickSetbackMm: 50, shelfCount: 4, doorCount: 3, partitionCount: 2, hangingRail: true, drawerCount: 0, drawerFrontHeightMm: 150 } },
];

/** A new cabinet from a preset, keeping the construction settings and materials of `like`. */
export function cabinetFromPreset(id: CabinetPresetId, like: CabinetConfig = DEFAULT_CABINET): CabinetConfig {
  const preset = CABINET_PRESETS.find((p) => p.id === id) ?? CABINET_PRESETS[0]!;
  return { ...structuredClone(like), ...preset.shape };
}

/**
 * Fill fields added after contract 1 so designs saved before them open in
 * the editor. The engine applies the same defaults on its side.
 */
export function normalizePlanInput(input: PlanInput): PlanInput {
  const fill = (c: CabinetConfig): CabinetConfig => ({
    ...CABINET_FIELD_DEFAULTS,
    ...c,
    hardware: { ...DEFAULT_HARDWARE, ...(c.hardware ?? {}) },
  });
  return { ...input, cabinet: fill(input.cabinet), ...(input.extraCabinets ? { extraCabinets: input.extraCabinets.map(fill) } : {}) };
}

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
