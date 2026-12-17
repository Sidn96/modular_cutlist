import { z } from 'zod';
import { CONTRACT_VERSION } from './engine.js';

// Shape checks only. Manufacturing rules (limits, feasibility) live in the engine.
const finite = z.number();

export const sheetMaterialSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  thicknessMm: finite,
  sheetLengthMm: finite,
  sheetWidthMm: finite,
  hasGrain: z.boolean(),
  pricePerSheet: finite,
});

export const cabinetConfigSchema = z.object({
  name: z.string().max(120),
  widthMm: finite,
  heightMm: finite,
  depthMm: finite,
  toeKickHeightMm: finite,
  toeKickSetbackMm: finite,
  backType: z.enum(['grooved', 'overlay']),
  grooveDepthMm: finite,
  backSetbackMm: finite,
  shelfCount: finite,
  shelfFrontSetbackMm: finite,
  shelfClearanceMm: finite,
  doorCount: finite,
  doorGapMm: finite,
  edgeBandThicknessMm: finite,
  edgeBandDeductFromCut: z.boolean(),
  edgeBandAllowanceMm: finite,
  edgeBandPricePerMeter: finite,
  carcassMaterial: sheetMaterialSchema,
  backMaterial: sheetMaterialSchema,
  // Added after contract 1: optional on input, filled with the engine defaults.
  partitionCount: finite.default(0),
  hangingRail: z.boolean().default(false),
  drawerCount: finite.default(0),
  drawerFrontHeightMm: finite.default(150),
  drawerSideClearanceMm: finite.default(12.5),
  hardware: z
    .object({
      hinge: finite.default(80),
      drawerRunnerPair: finite.default(350),
      handle: finite.default(60),
      shelfSupport: finite.default(2),
      hangingRailPerMeter: finite.default(150),
    })
    .default({ hinge: 80, drawerRunnerPair: 350, handle: 60, shelfSupport: 2, hangingRailPerMeter: 150 }),
});

export const nestConfigSchema = z.object({
  kerfMm: finite,
  trimMm: finite,
  minOffcutLengthMm: finite,
  minOffcutWidthMm: finite,
  level: z.enum(['basic', 'standard', 'advanced']).optional(),
});

export const planInputSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION),
  cabinet: cabinetConfigSchema,
  nest: nestConfigSchema,
  // MAX_CABINETS - 1; the engine enforces the same cap.
  extraCabinets: z.array(cabinetConfigSchema).max(49).optional(),
});
