import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { Prisma } from '@prisma/client';
import type { AppContext } from './context.js';
import { AppError } from './lib/errors.js';
import { sessionResolver } from './plugins/auth.js';
import { installPayloadEncryption } from './plugins/payload-encryption.js';
import { authRoutes } from './modules/auth/routes.js';
import { orgRoutes } from './modules/org/routes.js';
import { materialRoutes } from './modules/materials/routes.js';
import { projectRoutes } from './modules/projects/routes.js';
import { exportRoutes } from './modules/exports/routes.js';
import { billingRoutes } from './modules/billing/routes.js';
import { inventoryRoutes } from './modules/inventory/routes.js';
import { adminRoutes } from './modules/admin/routes.js';
import { emailWebhookRoutes } from './modules/email/routes.js';
import { engineVersion } from './lib/engine.js';
import { randomUUID } from 'node:crypto';

export const CSRF_HEADER = 'x-panelura-csrf';

export async function buildApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger: ctx.env.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization'] },
    bodyLimit: 1_048_576,
    trustProxy: true,
    // Correlation id: honour a proxy-supplied id (bounded), otherwise generate one; echoed as x-request-id.
    genReqId: (req) => {
      const given = req.headers['x-request-id'];
      return typeof given === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(given) ? given : randomUUID();
    },
    requestIdHeader: false,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('auth', null);

  await app.register(helmet, { contentSecurityPolicy: false }); // JSON API; the SPA sets its own CSP.
  await app.register(cors, { origin: ctx.env.APP_ORIGIN, credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  await app.register(swagger, {
    openapi: { info: { title: 'Panelura API', version: '1' }, servers: [{ url: '/' }] },
    transform: jsonSchemaTransform,
  });
  if (ctx.env.NODE_ENV !== 'production') await app.register(swaggerUi, { routePrefix: '/docs' });

  // CSRF: browsers cannot add a custom header to a cross-site request without a
  // CORS preflight, which only APP_ORIGIN passes. Webhooks are verified by signature instead.
  app.addHook('onRequest', async (req) => {
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (unsafe && req.url.startsWith('/v1/') && !req.url.startsWith('/v1/webhooks/') && req.headers[CSRF_HEADER] !== '1') {
      throw new AppError(403, 'csrf', 'Missing CSRF header.');
    }
  });
  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });
  // Before the routes: adds the key endpoint, the encrypted body parser and the response sealer.
  installPayloadEncryption(app, ctx);
  app.addHook('preHandler', sessionResolver(ctx));
  // Suspended workspaces are read-only (members can still sign out, switch workspace and see billing).
  app.addHook('preHandler', async (req) => {
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (unsafe && req.auth?.orgSuspended && !/^\/v1\/(auth|billing)\//.test(req.url)) {
      throw new AppError(423, 'workspace_suspended', 'This workspace is suspended and read-only. Contact support.');
    }
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: { code: 'invalid_request', message: 'Some fields are invalid.', details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })) },
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return reply.status(409).send({ error: { code: 'duplicate', message: 'That already exists.' } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: err.code ?? 'bad_request', message: err.message } });
    }
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong on our side. Please try again.', requestId: req.id } });
  });

  app.get('/healthz', async () => ({ ok: true }));
  app.get('/readyz', async () => {
    await ctx.prisma.$queryRaw`SELECT 1`;
    return { ok: true, engine: engineVersion() };
  });

  await app.register(async (v1) => {
    await authRoutes(v1, ctx);
    await orgRoutes(v1, ctx);
    await materialRoutes(v1, ctx);
    await projectRoutes(v1, ctx);
    await exportRoutes(v1, ctx);
    await billingRoutes(v1, ctx);
    await inventoryRoutes(v1, ctx);
    await adminRoutes(v1, ctx);
    await emailWebhookRoutes(v1, ctx);
  }, { prefix: '/v1' });

  return app;
}
