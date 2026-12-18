import type { EmailStatus } from '@prisma/client';
import type { AppContext } from '../context.js';
import { EmailSendError } from './email.js';
import { templates, type TemplateName } from './email-templates.js';
import { COLUMNS, fieldCipher } from './field-crypto.js';

type DataOf<T extends TemplateName> = Parameters<(typeof templates)[T]>[0];

export interface Delivery {
  id: string;
  status: EmailStatus;
  error: string | null;
}

/**
 * Ask the configured provider to send one email and record the outcome. Never throws:
 * callers decide what a failure means and must report it truthfully to the user.
 * The recorded row never contains the body (bodies carry single-use links).
 */
export async function deliver<T extends TemplateName>(
  ctx: AppContext,
  input: { to: string; userId: string | null; template: T; data: DataOf<T> },
): Promise<Delivery> {
  const rendered = (templates[input.template] as (d: DataOf<T>) => ReturnType<(typeof templates)[T]>)(input.data);
  let status: EmailStatus;
  let messageId: string | null = null;
  let error: string | null = null;
  try {
    messageId = (await ctx.mailer.send({ to: input.to, ...rendered })).messageId;
    status = ctx.mailer.delivers ? 'accepted' : 'logged';
  } catch (err) {
    status = 'failed';
    error = err instanceof EmailSendError ? err.message : `Unexpected email error: ${(err as Error).message}`.slice(0, 300);
  }
  const fc = fieldCipher(ctx.env);
  const row = await ctx.prisma.emailMessage.create({
    data: { userId: input.userId, toAddress: fc.encrypt(input.to, COLUMNS.emailTo), toAddressHash: fc.blindIndex(input.to, COLUMNS.emailTo), template: input.template, provider: ctx.mailer.provider, providerMessageId: messageId, status, error },
  });
  return { id: row.id, status, error };
}

/** Delivery states only move forward (a late "sent" must not overwrite "bounced"). */
const RANK: Record<EmailStatus, number> = { failed: 0, logged: 0, accepted: 1, delayed: 2, delivered: 3, bounced: 4, complained: 5 };
export const isProgress = (from: EmailStatus, to: EmailStatus) => RANK[to] > RANK[from];
