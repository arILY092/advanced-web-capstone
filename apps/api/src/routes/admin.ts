import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import argon2 from 'argon2';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { requireRole } from '../plugins/auth.js';
import { ErrorSchema, IdParam, PageQuery, RoleEnum, UserPublic, paged } from '../schemas.js';

const admin = requireRole('ADMIN');

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/admin/users',
    {
      preHandler: admin,
      schema: {
        tags: ['admin'],
        summary: 'Пользователи с поиском, фильтром по роли и пагинацией',
        querystring: PageQuery.extend({ role: RoleEnum.optional(), q: z.string().trim().max(100).optional() }),
        response: { 200: paged(UserPublic), 403: ErrorSchema },
      },
    },
    async (req) => {
      const { page, pageSize, role, q } = req.query;
      const where = {
        role,
        OR: q
          ? [
              { email: { contains: q, mode: 'insensitive' as const } },
              { fullName: { contains: q, mode: 'insensitive' as const } },
            ]
          : undefined,
      };
      const [total, items] = await prisma.$transaction([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          select: { id: true, email: true, fullName: true, role: true, isActive: true },
          orderBy: { createdAt: 'asc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return { items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
    },
  );

  app.post(
    '/admin/doctors',
    {
      preHandler: admin,
      schema: {
        tags: ['admin'],
        summary: 'Создать учётную запись врача с профилем',
        body: z.object({
          email: z.string().trim().toLowerCase().email(),
          password: z.string().min(8).max(128),
          fullName: z.string().trim().min(2).max(120),
          specialty: z.string().trim().min(2).max(80),
          room: z.string().trim().min(1).max(20),
        }),
        response: { 201: UserPublic, 400: ErrorSchema, 409: ErrorSchema },
      },
    },
    async (req, reply) => {
      const b = req.body;
      if (await prisma.user.findUnique({ where: { email: b.email } })) throw conflict('Email уже занят');
      const passwordHash = await argon2.hash(b.password, { type: argon2.argon2id });
      const user = await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            email: b.email,
            fullName: b.fullName,
            passwordHash,
            role: 'DOCTOR',
            doctorProfile: { create: { specialty: b.specialty, room: b.room } },
          },
          select: { id: true, email: true, fullName: true, role: true, isActive: true },
        });
        await audit(tx, req.user.sub, 'admin.doctor_create', 'User', u.id);
        return u;
      });
      return reply.code(201).send(user);
    },
  );

  app.patch(
    '/admin/users/:id',
    {
      preHandler: admin,
      schema: {
        tags: ['admin'],
        summary: 'Активировать/заблокировать пользователя',
        params: IdParam,
        body: z.object({ isActive: z.boolean() }),
        response: { 200: UserPublic, 400: ErrorSchema, 404: ErrorSchema },
      },
    },
    async (req) => {
      if (req.params.id === req.user.sub) throw badRequest('Нельзя заблокировать самого себя');
      const exists = await prisma.user.findUnique({ where: { id: req.params.id } });
      if (!exists) throw notFound('Пользователь не найден');
      return prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: req.params.id },
          data: { isActive: req.body.isActive },
          select: { id: true, email: true, fullName: true, role: true, isActive: true },
        });
        await audit(tx, req.user.sub, req.body.isActive ? 'admin.user_activate' : 'admin.user_block', 'User', u.id);
        return u;
      });
    },
  );

  app.get(
    '/admin/audit-logs',
    {
      preHandler: admin,
      schema: {
        tags: ['admin'],
        summary: 'Журнал аудита (пагинация, фильтр по действию)',
        querystring: PageQuery.extend({ action: z.string().max(60).optional() }),
        response: {
          200: paged(
            z.object({
              id: z.string(),
              action: z.string(),
              entity: z.string(),
              entityId: z.string().nullable(),
              actorEmail: z.string().nullable(),
              createdAt: z.string(),
            }),
          ),
        },
      },
    },
    async (req) => {
      const { page, pageSize, action } = req.query;
      const where = action ? { action } : {};
      const [total, rows] = await prisma.$transaction([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          include: { actor: { select: { email: true } } },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return {
        items: rows.map((r) => ({
          id: r.id,
          action: r.action,
          entity: r.entity,
          entityId: r.entityId,
          actorEmail: r.actor?.email ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },
  );

  app.get(
    '/admin/stats',
    {
      preHandler: admin,
      schema: {
        tags: ['admin'],
        summary: 'Агрегированная статистика по записям и специальностям',
        response: {
          200: z.object({
            appointmentsByStatus: z.record(z.string(), z.number()),
            bySpecialty: z.array(z.object({ specialty: z.string(), booked: z.number(), open: z.number() })),
            users: z.record(z.string(), z.number()),
          }),
        },
      },
    },
    async () => {
      const [byStatus, byRole, bySpec] = await Promise.all([
        prisma.appointment.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
        // Параметров нет — запрос статический; Prisma $queryRaw с шаблоном безопасно экранирует значения.
        prisma.$queryRaw<{ specialty: string; booked: bigint; open: bigint }[]>`
          SELECT d."specialty",
                 COUNT(*) FILTER (WHERE s."status" = 'BOOKED') AS booked,
                 COUNT(*) FILTER (WHERE s."status" = 'OPEN' AND s."startsAt" > now()) AS open
          FROM "Slot" s JOIN "DoctorProfile" d ON d."id" = s."doctorId"
          GROUP BY d."specialty" ORDER BY d."specialty"`,
      ]);
      return {
        appointmentsByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
        users: Object.fromEntries(byRole.map((r) => [r.role, r._count._all])),
        bySpecialty: bySpec.map((r) => ({ specialty: r.specialty, booked: Number(r.booked), open: Number(r.open) })),
      };
    },
  );
};
