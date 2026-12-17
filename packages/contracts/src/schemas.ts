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
});
