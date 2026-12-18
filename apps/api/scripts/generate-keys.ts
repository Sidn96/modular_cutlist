/**
 * Print fresh values for the encryption settings. Put them in the secret store, not in git.
 *
 *   pnpm --filter @panelura/api keys:generate [keyId]
 *
 * To rotate the column key, append the new `id:key` to FIELD_ENCRYPTION_KEYS (keep the old
 * ones), deploy, then run encrypt:existing --apply. Never change FIELD_INDEX_KEY on its own:
 * recipient lookups would stop matching until every row's hash is recomputed.
 */
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const id = process.argv[2] ?? `k${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

console.log(`FIELD_ENCRYPTION_KEYS=${id}:${randomBytes(32).toString('base64')}`);
console.log(`FIELD_INDEX_KEY=${randomBytes(32).toString('base64')}`);
console.log(`PAYLOAD_PRIVATE_KEY=${privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')}`);
