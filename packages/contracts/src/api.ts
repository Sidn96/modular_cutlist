// Request/response shapes shared by the API and the web client.
import { z } from 'zod';
import { planInputSchema } from './schemas.js';
import type { PlanInput } from './engine.js';
import type { Entitlements, PlanCode } from './plans.js';

export const ROLES = ['owner', 'admin', 'designer', 'workshop'] as const;
export type Role = (typeof ROLES)[number];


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
  user: { id: string; email: string; name: string; emailVerified: boolean; platformAdmin: boolean };
  /** State of the newest verification email, so the UI never claims a send that did not happen. */
  verificationEmail: VerificationEmailState | null;
  org: { id: string; name: string };
  role: Role;
  plan: PlanCode;
  entitlements: Entitlements;
}

export type EmailDeliveryStatus = 'logged' | 'accepted' | 'delivered' | 'delayed' | 'bounced' | 'complained' | 'failed';

export interface VerificationEmailState {
  status: EmailDeliveryStatus;
  /** When the provider accepted (or rejected) the request. */
  at: string;
  /** True when no real provider is configured (development): the link is in the server log. */
  devOnly: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  currentRevision: number;
  archived: boolean;
  updatedAt: string;
  /** Revision recorded as cut (inventory updated), if any. */
  cutRevision: number | null;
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
