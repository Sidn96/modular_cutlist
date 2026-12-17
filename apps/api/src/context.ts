import type { PrismaClient } from '@prisma/client';
import type { Env } from './config/env.js';
import type { Mailer } from './lib/email.js';
import type { ObjectStorage } from './lib/storage.js';
import type { PaymentProvider } from './modules/billing/provider.js';

export interface AppContext {
  env: Env;
  prisma: PrismaClient;
  storage: ObjectStorage;
  mailer: Mailer;
  /** null until payment credentials are configured. */
  payments: PaymentProvider | null;
}
