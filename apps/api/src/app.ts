import crypto from 'node:crypto';
import Fastify, { type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import { AppError } from './lib/errors.js';
import { prisma } from './lib/prisma.js';
import { TtlCache } from './lib/cache.js';
import { AUTH_COOKIE } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { slotRoutes } from './routes/slots.js';
import { appointmentRoutes } from './routes/appointments.js';
import { notificationRoutes } from './routes/notifications.js';
import { adminRoutes } from './routes/admin.js';

export async function buildApp(config: AppConfig, opts: FastifyServerOptions = {}) {
  const app = Fastify({
    genReqId: () => crypto.randomUUID(),
    logger:
      config.NODE_ENV === 'test'
        ? false
        : { level: config.LOG_LEVEL, redact: ['req.headers.cookie', 'req.body.password'] },
    ...opts,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // Swagger UI использует inline-стили и скрипты
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
      },
    },
  });
  await app.register(cors, { origin: config.CORS_ORIGIN.split(','), credentials: true });
  await app.register(cookie);
  await app.register(jwt, {
    secret: config.JWT_SECRET,
    cookie: { cookieName: AUTH_COOKIE, signed: false },
  });
  await app.register(rateLimit, { max: config.RATE_LIMIT_MAX, timeWindow: '1 minute' });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Clinic Appointment Booking API',
        version: '1.0.0',
        description: 'REST API системы записи в клинику. Аутентификация: httpOnly cookie access_token (JWT).',
      },
      components: { securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: AUTH_COOKIE } } },
      security: [{ cookieAuth: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((err: import('fastify').FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Некорректные входные данные',
          details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
          requestId: req.id,
        },
      });
    }
    if (err instanceof AppError) {
      return reply
        .code(err.statusCode)
        .send({ error: { code: err.code, message: err.message, details: err.details, requestId: req.id } });
    }
    if (err.statusCode === 429) {
      return reply
        .code(429)
        .send({ error: { code: 'RATE_LIMITED', message: 'Слишком много запросов', requestId: req.id } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply
        .code(err.statusCode)
        .send({ error: { code: err.code ?? 'BAD_REQUEST', message: err.message, requestId: req.id } });
    }
    req.log.error(err);
    // Детали 5xx не раскрываются клиенту.
    return reply
      .code(500)
      .send({ error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера', requestId: req.id } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Маршрут не найден' } }),
  );

  // Liveness: процесс жив (без зависимостей). Readiness: доступна БД.
  app.get(
    '/health/live',
    {
      config: { rateLimit: false },
      schema: {
        tags: ['ops'],
        summary: 'Liveness-проба',
        security: [],
        response: { 200: z.object({ status: z.literal('ok') }) },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  const ready = async (_req: unknown, reply: import('fastify').FastifyReply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' as const, db: 'up' as const, uptimeSec: Math.round(process.uptime()) };
    } catch {
      return reply.code(503).send({ status: 'degraded' as const, db: 'down' as const });
    }
  };
  const readySchema = {
    tags: ['ops'],
    security: [],
    response: {
      200: z.object({ status: z.literal('ok'), db: z.literal('up'), uptimeSec: z.number() }),
      503: z.object({ status: z.literal('degraded'), db: z.literal('down') }),
    },
  };
  app.get(
    '/health',
    { config: { rateLimit: false }, schema: { ...readySchema, summary: 'Health check (включая БД)' } },
    ready,
  );
  app.get(
    '/health/ready',
    { config: { rateLimit: false }, schema: { ...readySchema, summary: 'Readiness-проба (БД)' } },
    ready,
  );

  const slotCache = new TtlCache<never>(config.SLOT_CACHE_TTL_MS);
  await app.register(
    async (api) => {
      await api.register(authRoutes, { cookieSecure: config.COOKIE_SECURE, loginMax: config.LOGIN_RATE_LIMIT_MAX });
      await api.register(slotRoutes, { cache: slotCache });
      await api.register(appointmentRoutes, { cache: slotCache });
      await api.register(notificationRoutes);
      await api.register(adminRoutes);
    },
    { prefix: '/api' },
  );

  return app;
}
