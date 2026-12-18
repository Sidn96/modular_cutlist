/**
 * Encrypt rows written before field encryption, and re-encrypt rows under an old key
 * after FIELD_ENCRYPTION_KEYS gains a new last entry. Safe to run repeatedly.
 *
 *   pnpm --filter @panelura/api encrypt:existing          # dry run: counts only
 *   pnpm --filter @panelura/api encrypt:existing --apply
 *
 * After a rotation, once this reports nothing left to do, the old key can be removed.
 */
import type { Prisma } from '@prisma/client';
import { loadEnv } from '../src/config/env.js';
import { createPrisma, withSystem } from '../src/db.js';
import { COLUMNS, fieldCipher, isEncrypted } from '../src/lib/field-crypto.js';

const apply = process.argv.includes('--apply');
const env = loadEnv();
const prisma = createPrisma();
const fc = fieldCipher(env);
const current = (v: string) => v.startsWith(`enc:v1:${fc.activeKeyId}:`);
const BATCH = 500;

async function run(name: string, step: (cursor: string | undefined) => Promise<{ seen: number; changed: number; last?: string }>) {
  let cursor: string | undefined;
  let seen = 0;
  let changed = 0;
  for (;;) {
    const r = await step(cursor);
    seen += r.seen;
    changed += r.changed;
    if (r.seen < BATCH || !r.last) break;
    cursor = r.last;
  }
  console.log(`${name}: ${seen} rows, ${changed} ${apply ? 'encrypted' : 'to encrypt'}`);
}

await run('email_messages.to_address', async (cursor) => {
  const rows = await prisma.emailMessage.findMany({ take: BATCH, orderBy: { id: 'asc' }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, toAddress: true, toAddressHash: true } });
  let changed = 0;
  for (const r of rows) {
    if (current(r.toAddress) && r.toAddressHash) continue;
    changed++;
    if (!apply) continue;
    const plain = fc.decrypt(r.toAddress, COLUMNS.emailTo);
    await prisma.emailMessage.update({ where: { id: r.id }, data: { toAddress: fc.encrypt(plain, COLUMNS.emailTo), toAddressHash: fc.blindIndex(plain, COLUMNS.emailTo) } });
  }
  return { seen: rows.length, changed, last: rows.at(-1)?.id };
});

await run('invites.email', (cursor) => withSystem(prisma, async (tx) => {
  const rows = await tx.invite.findMany({ take: BATCH, orderBy: { id: 'asc' }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, email: true } });
  let changed = 0;
  for (const r of rows) {
    if (current(r.email)) continue;
    changed++;
    if (apply) await tx.invite.update({ where: { id: r.id }, data: { email: fc.encrypt(fc.decrypt(r.email, COLUMNS.inviteEmail), COLUMNS.inviteEmail) } });
  }
  return { seen: rows.length, changed, last: rows.at(-1)?.id };
}));

await run('webhook_events.payload', (cursor) => withSystem(prisma, async (tx) => {
  const rows = await tx.webhookEvent.findMany({ take: BATCH, orderBy: { id: 'asc' }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, payload: true } });
  let changed = 0;
  for (const r of rows) {
    if (r.payload === null) continue;
    const enc = (r.payload as { enc?: unknown }).enc;
    if (isEncrypted(enc) && current(enc)) continue;
    changed++;
    if (apply) {
      const plain = fc.decryptJson<unknown>(r.payload, COLUMNS.webhookPayload);
      await tx.webhookEvent.update({ where: { id: r.id }, data: { payload: fc.encryptJson(plain, COLUMNS.webhookPayload) as Prisma.InputJsonValue } });
    }
  }
  return { seen: rows.length, changed, last: rows.at(-1)?.id };
}));

if (!apply) console.log('Dry run. Re-run with --apply to write changes.');
await prisma.$disconnect();
