// Request/response shapes shared by the API and the web client.
import { z } from 'zod';
import { planInputSchema } from './schemas.js';
import type { PlanInput } from './engine.js';

export const ROLES = ['owner', 'admin', 'designer', 'workshop'] as const;
export type Role = (typeof ROLES)[number];

export const PLAN_CODES = ['free', 'starter', 'professional', 'workshop'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(10).max(200),
  workspaceName: z.string().trim().min(1).max(80),
});

export const loginSchema = z.object({
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(200),
});

export const projectCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  inputs: planInputSchema.optional(),
});

export const draftSaveSchema = z.object({
  inputs: planInputSchema,
  label: z.string().trim().max(120).optional(),
});

export interface Me {
  user: { id: string; email: string; name: string; emailVerified: boolean };
  org: { id: string; name: string };
  role: Role;
  plan: PlanCode;
  entitlements: Entitlements;
}

export interface Entitlements {
  maxProjects: number | null;
  maxMembers: number;
  csvExport: boolean;
  pdfExport: boolean;
  dxfExport: boolean;
  inventory: boolean;
  monthlyExports: number | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  currentRevision: number;
  archived: boolean;
  updatedAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  inputs: PlanInput;
}

export interface RevisionSummary {
  number: number;
  kind: 'autosave' | 'named';
  label: string | null;
  createdAt: string;
  createdBy: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
