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
  finish: z
    .object({
      exterior: sheetMaterialSchema.nullable().default(null),
      interior: sheetMaterialSchema.nullable().default(null),
      exposedSides: z.enum(['both', 'left', 'right', 'none']).default('both'),
      overhangMm: finite.default(5),
    })
    .default({ exterior: null, interior: null, exposedSides: 'both', overhangMm: 5 }),
  blindWidthMm: finite.default(0),
  blindSide: z.enum(['left', 'right']).default('left'),
});

export const nestConfigSchema = z.object({
  kerfMm: finite,
  trimMm: finite,
  minOffcutLengthMm: finite,
  minOffcutWidthMm: finite,
  level: z.enum(['basic', 'standard', 'advanced']).optional(),
  stockOffcuts: z
    .array(z.object({ id: z.string().min(1).max(64), materialId: z.string().min(1).max(64), lengthMm: finite, widthMm: finite }))
    .max(200)
    .optional(),
});

const openingSchema = z.object({
  kind: z.string().trim().min(1).max(40),
  fromLeftMm: finite,
  widthMm: finite,
  fromFloorMm: finite,
  heightMm: finite,
});

export const roomLayoutSchema = z.object({
  walls: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        side: z.enum(['back', 'left', 'right']),
        lengthMm: finite,
        heightMm: finite.default(0),
        openings: z.array(openingSchema).max(20).default([]),
      }),
    )
    .min(1)
    .max(3),
  placements: z.array(z.object({ wall: z.number().int().min(0).max(2), elevationMm: finite.default(0) })).max(50),
  maxFillerMm: finite.default(150),
  countertopPricePerMeter: finite.default(0),
});

export const planInputSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION),
  cabinet: cabinetConfigSchema,
  nest: nestConfigSchema,
  // MAX_CABINETS - 1; the engine enforces the same cap.
  extraCabinets: z.array(cabinetConfigSchema).max(49).optional(),
  layout: roomLayoutSchema.nullable().optional(),
});
