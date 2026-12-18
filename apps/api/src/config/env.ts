import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';
import { parseKeyRing } from '../lib/field-crypto.js';

const optional = z.string().trim().optional().transform((v) => (v ? v : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Deployment tier. staging and production both run NODE_ENV=production. */
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']).optional(),
  PORT: z.coerce.number().int().default(4000),
  /** Per-IP limit for sign-up, sign-in and email-sending endpoints. */
  AUTH_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),
  /** Per-IP limit on accepting team invites (the token is the secret, so keep it low). */
  INVITE_ACCEPT_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),
  APP_ORIGIN: z.url(),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('storage'),
  S3_ENDPOINT: optional,
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  /** log: prints mail to the server log (development only). memory: tests. smtp / resend: real delivery. */
  EMAIL_DRIVER: z.enum(['log', 'memory', 'smtp', 'resend']).default('log'),
  SMTP_URL: optional,
  RESEND_API_KEY: optional,
  /** Svix signing secret (whsec_...) of the Resend webhook, for delivery/bounce events. */
  RESEND_WEBHOOK_SECRET: optional,
  EMAIL_FROM: z.string().default('Panelura <no-reply@example.com>'),
  RAZORPAY_KEY_ID: optional,
  RAZORPAY_KEY_SECRET: optional,
  RAZORPAY_WEBHOOK_SECRET: optional,
  RAZORPAY_PLAN_BASIC: optional,
  RAZORPAY_PLAN_STARTER: optional,
  RAZORPAY_PLAN_PROFESSIONAL: optional,
  RAZORPAY_PLAN_WORKSHOP: optional,
  /** Column encryption keys, `id:base64(32 bytes)` comma-separated; the last one encrypts. */
  FIELD_ENCRYPTION_KEYS: optional,
  /** HMAC key (base64, 32 bytes) for blind indexes on encrypted columns. Never rotate it casually. */
  FIELD_INDEX_KEY: optional,
  /** off: plain JSON only. optional: clients may encrypt. required: /v1 clients must encrypt (webhooks exempt). */
  PAYLOAD_ENCRYPTION: z.enum(['off', 'optional', 'required']).default('optional'),
  /** Server ECDH P-256 private key for payload encryption, base64 PKCS#8 DER. */
  PAYLOAD_PRIVATE_KEY: optional,
});

export type Env = z.infer<typeof schema> & { APP_ENV: 'development' | 'test' | 'staging' | 'production' };

const RAZORPAY_VARS = [
  'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_PLAN_BASIC', 'RAZORPAY_PLAN_STARTER', 'RAZORPAY_PLAN_PROFESSIONAL', 'RAZORPAY_PLAN_WORKSHOP',
] as const;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid environment:\n  ${issues}`);
  }
  const raw = parsed.data;
  const env: Env = { ...raw, APP_ENV: raw.APP_ENV ?? (raw.NODE_ENV === 'production' ? 'production' : raw.NODE_ENV) };
  const fail = (msg: string) => { throw new Error(`Invalid environment: ${msg}`); };

  const razorpaySet = RAZORPAY_VARS.filter((k) => env[k]);
  if (razorpaySet.length > 0 && razorpaySet.length < RAZORPAY_VARS.length) {
    fail(`Razorpay is partly configured. Set all of ${RAZORPAY_VARS.join(', ')} or none (missing: ${RAZORPAY_VARS.filter((k) => !env[k]).join(', ')}).`);
  }
  if (env.STORAGE_DRIVER === 's3' && (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY)) {
    fail('STORAGE_DRIVER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
  }
  if (env.EMAIL_DRIVER === 'smtp' && !env.SMTP_URL) fail('EMAIL_DRIVER=smtp needs SMTP_URL');
  if (env.EMAIL_DRIVER === 'resend' && !env.RESEND_API_KEY) fail('EMAIL_DRIVER=resend needs RESEND_API_KEY');
  if (env.FIELD_ENCRYPTION_KEYS) {
    try { parseKeyRing(env.FIELD_ENCRYPTION_KEYS); } catch (e) { fail(`FIELD_ENCRYPTION_KEYS: ${(e as Error).message}`); }
  }
  if (env.FIELD_INDEX_KEY && Buffer.from(env.FIELD_INDEX_KEY, 'base64').length !== 32) fail('FIELD_INDEX_KEY must be 32 bytes, base64-encoded');
  if (env.PAYLOAD_PRIVATE_KEY) {
    try {
      const key = createPrivateKey({ key: Buffer.from(env.PAYLOAD_PRIVATE_KEY, 'base64'), format: 'der', type: 'pkcs8' });
      if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('not a P-256 key');
    } catch (e) { fail(`PAYLOAD_PRIVATE_KEY must be a base64 PKCS#8 P-256 private key (${(e as Error).message})`); }
  }

  if (env.NODE_ENV === 'production') {
    // No silent fallback to development services outside development.
    if (env.STORAGE_DRIVER !== 's3') fail('production and staging require STORAGE_DRIVER=s3');
    if (env.EMAIL_DRIVER !== 'smtp' && env.EMAIL_DRIVER !== 'resend') fail('production and staging require EMAIL_DRIVER=smtp or resend');
    if (!env.APP_ORIGIN.startsWith('https://')) fail('production and staging require an https APP_ORIGIN');
    if (/change-me/i.test(env.SESSION_SECRET)) fail('SESSION_SECRET is still the example value');
    if (razorpaySet.length === 0) fail('production and staging require Razorpay to be configured');
    // Derived development keys would tie stored data to SESSION_SECRET; real deployments set their own.
    if (!env.FIELD_ENCRYPTION_KEYS || !env.FIELD_INDEX_KEY) fail('production and staging require FIELD_ENCRYPTION_KEYS and FIELD_INDEX_KEY');
    // Without a fixed key each replica would generate its own and clients would fail across instances.
    if (env.PAYLOAD_ENCRYPTION !== 'off' && !env.PAYLOAD_PRIVATE_KEY) fail('PAYLOAD_ENCRYPTION needs PAYLOAD_PRIVATE_KEY in production and staging (or set it to off)');
    const live = env.RAZORPAY_KEY_ID!.startsWith('rzp_live_');
    const test = env.RAZORPAY_KEY_ID!.startsWith('rzp_test_');
    if (env.APP_ENV === 'production' && !live) fail('APP_ENV=production requires a live Razorpay key (rzp_live_...)');
    if (env.APP_ENV === 'staging' && !test) fail('APP_ENV=staging requires a test Razorpay key (rzp_test_...)');
  } else if (env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')) {
    fail('Live Razorpay keys are only accepted with NODE_ENV=production and APP_ENV=production');
  }
  return env;
}
