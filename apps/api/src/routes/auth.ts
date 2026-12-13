import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import argon2 from 'argon2';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { conflict, unauthorized } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { AUTH_COOKIE, authenticate } from '../plugins/auth.js';
import { ErrorSchema, UserPublic } from '../schemas.js';

const Credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(128),
});
const RegisterBody = Credentials.extend({ fullName: z.string().trim().min(2).max(120) });

const TOKEN_TTL_SEC = 60 * 60 * 8;

export const authRoutes: FastifyPluginAsyncZod<{ cookieSecure: boolean; loginMax: number }> = async (app, opts) => {
  const setCookie = (reply: import('fastify').FastifyReply, token: string) =>
    reply.setCookie(AUTH_COOKIE, token, {
      httpOnly: true,
      secure: opts.cookieSecure,
      sameSite: 'strict',
      path: '/',
      maxAge: TOKEN_TTL_SEC,
    });

  const toPublic = (u: {
    id: string;
    email: string;
    fullName: string;
    role: 'PATIENT' | 'DOCTOR' | 'ADMIN';
    isActive: boolean;
  }) => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    isActive: u.isActive,
  });

  app.post(
    '/auth/register',
    {
      config: { rateLimit: { max: opts.loginMax, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Регистрация пациента (роль PATIENT назначается принудительно)',
        body: RegisterBody,
        response: { 201: UserPublic, 400: ErrorSchema, 409: ErrorSchema },
      },
    },
    async (req, reply) => {
      const { email, password, fullName } = req.body;
      const exists = await prisma.user.findUnique({ where: { email } });
      if (exists) throw conflict('Пользователь с таким email уже существует');
      const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
      const user = await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({ data: { email, passwordHash, fullName, role: 'PATIENT' } });
        await audit(tx, u.id, 'user.register', 'User', u.id);
        return u;
      });
      setCookie(reply, app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: TOKEN_TTL_SEC }));
      return reply.code(201).send(toPublic(user));
    },
  );

  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: opts.loginMax, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Вход: устанавливает httpOnly cookie с JWT',
        body: Credentials,
        response: { 200: UserPublic, 400: ErrorSchema, 401: ErrorSchema },
      },
    },
    async (req, reply) => {
      const { email, password } = req.body;
      const user = await prisma.user.findUnique({ where: { email } });
      // Одинаковое сообщение для «нет пользователя» и «неверный пароль» — против перебора email.
      const ok = user ? await argon2.verify(user.passwordHash, password) : false;
      if (!user || !ok || !user.isActive) {
        await prisma.auditLog.create({
          data: { actorId: user?.id ?? null, action: 'auth.login_failed', entity: 'User', meta: { email } },
        });
        throw unauthorized('Неверный email или пароль');
      }
      await prisma.auditLog.create({
        data: { actorId: user.id, action: 'auth.login', entity: 'User', entityId: user.id },
      });
      setCookie(reply, app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: TOKEN_TTL_SEC }));
      return toPublic(user);
    },
  );

  app.post(
    '/auth/logout',
    { schema: { tags: ['auth'], summary: 'Выход: удаляет cookie', response: { 204: z.null() } } },
    async (_req, reply) => {
      reply.clearCookie(AUTH_COOKIE, { path: '/' });
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/auth/me',
    {
      preHandler: authenticate,
      schema: { tags: ['auth'], summary: 'Текущий пользователь', response: { 200: UserPublic, 401: ErrorSchema } },
    },
    async (req) => {
      const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, include: { doctorProfile: true } });
      return { ...toPublic(u), doctorProfileId: u.doctorProfile?.id ?? null };
    },
  );
};
