import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { EmailStatus } from '@prisma/client';
import type { AppContext } from '../../context.js';
import { AppError } from '../../lib/errors.js';
import { isProgress } from '../../lib/mail.js';

const TOLERANCE_S = 5 * 60;

/**
 * Verify a Svix-signed webhook (Resend uses Svix): HMAC-SHA256 over "id.timestamp.body" with the
 * base64 secret after "whsec_"; the header lists "v1,<base64 signature>" entries separated by spaces.
 */
export function verifySvix(secret: string, headers: Record<string, string | string[] | undefined>, body: string, now = Date.now()): string {
  const id = String(headers['svix-id'] ?? '');
  const ts = String(headers['svix-timestamp'] ?? '');
  const sigs = String(headers['svix-signature'] ?? '');
  if (!id || !ts || !sigs) throw new AppError(400, 'bad_signature', 'Missing webhook signature headers.');
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > TOLERANCE_S) throw new AppError(400, 'bad_signature', 'Webhook timestamp is outside the allowed window.');
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest();
  const ok = sigs.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) return false;
    const given = Buffer.from(sig, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!ok) throw new AppError(400, 'bad_signature', 'Webhook signature is not valid.');
  return id;
}

const STATUS_BY_EVENT: Record<string, EmailStatus> = {
  'email.sent': 'accepted',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
};

export async function emailWebhookRoutes(app: FastifyInstance, ctx: AppContext) {
  await app.register(async (hooks) => {
    hooks.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    hooks.post('/webhooks/email/resend', { schema: { hide: true } }, async (req, reply) => {
      const secret = ctx.env.RESEND_WEBHOOK_SECRET;
      if (!secret) return reply.status(503).send({ error: { code: 'not_configured', message: 'Email webhooks are not configured.' } });
      const raw = String(req.body ?? '');
      const svixId = verifySvix(secret, req.headers, raw);
      const event = JSON.parse(raw) as { type?: string; data?: { email_id?: string } };
      const inserted = await ctx.prisma.$executeRaw`INSERT INTO webhook_events (id, provider, type, status) VALUES (${`resend:${svixId}`}, 'resend', ${event.type ?? 'unknown'}, 'received') ON CONFLICT (id) DO NOTHING`;
      if (inserted === 0) return reply.status(200).send({ ok: true, outcome: 'duplicate' });
      const status = event.type ? STATUS_BY_EVENT[event.type] : undefined;
      const messageId = event.data?.email_id;
      let outcome: 'processed' | 'ignored' = 'ignored';
      if (status && messageId) {
        const msg = await ctx.prisma.emailMessage.findUnique({ where: { providerMessageId: messageId } });
        if (msg && isProgress(msg.status, status)) {
          await ctx.prisma.emailMessage.update({ where: { id: msg.id }, data: { status, ...(status === 'bounced' || status === 'complained' ? { error: event.type } : {}) } });
          outcome = 'processed';
        }
      }
      await ctx.prisma.webhookEvent.update({ where: { id: `resend:${svixId}` }, data: { status: outcome, attempts: 1, processedAt: new Date() } });
      return reply.status(200).send({ ok: true, outcome });
    });
  });
}
