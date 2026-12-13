import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { badRequest, forbidden, notFound, conflict } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { authenticate, requireRole } from '../plugins/auth.js';
import { ErrorSchema, IdParam, PageQuery, SlotOut, paged } from '../schemas.js';
import { mapSlot, slotInclude } from '../lib/mappers.js';
import type { TtlCache } from '../lib/cache.js';

const SlotQuery = PageQuery.extend({
  doctorId: z.string().uuid().optional(),
  specialty: z.string().trim().max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z.enum(['OPEN', 'BOOKED', 'BLOCKED']).default('OPEN'),
});

const CreateSlotsBody = z
  .object({
    doctorId: z.string().uuid().optional().describe('Только для ADMIN; врач создаёт слоты себе'),
    startsAt: z.coerce.date(),
    count: z.number().int().min(1).max(48).default(1),
    durationMin: z.number().int().min(10).max(240).default(30),
  })
  .refine((b) => b.startsAt.getTime() > Date.now(), {
    message: 'Нельзя создавать слоты в прошлом',
    path: ['startsAt'],
  });

type SlotPage = {
  items: ReturnType<typeof mapSlot>[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
};

export const slotRoutes: FastifyPluginAsyncZod<{ cache: TtlCache<SlotPage> }> = async (app, { cache }) => {
  app.get(
    '/doctors',
    {
      preHandler: authenticate,
      schema: {
        tags: ['slots'],
        summary: 'Список врачей и специальностей',
        querystring: z.object({ specialty: z.string().max(80).optional() }),
        response: {
          200: z.array(z.object({ id: z.string(), fullName: z.string(), specialty: z.string(), room: z.string() })),
        },
      },
    },
    async (req) => {
      const docs = await prisma.doctorProfile.findMany({
        where: req.query.specialty ? { specialty: req.query.specialty } : undefined,
        include: { user: { select: { fullName: true } } },
        orderBy: { specialty: 'asc' },
      });
      return docs.map((d) => ({ id: d.id, fullName: d.user.fullName, specialty: d.specialty, room: d.room }));
    },
  );

  app.get(
    '/slots',
    {
      preHandler: authenticate,
      schema: {
        tags: ['slots'],
        summary: 'Поиск слотов с фильтрами и пагинацией',
        querystring: SlotQuery,
        response: { 200: paged(SlotOut), 400: ErrorSchema, 401: ErrorSchema },
      },
    },
    async (req, reply) => {
      const q = req.query;
      if (q.from && q.to && q.from > q.to) throw badRequest('Параметр from должен быть раньше to');
      const key = JSON.stringify(q);
      const cached = cache.get(key);
      if (cached) {
        reply.header('x-cache', 'HIT');
        return cached;
      }
      const where: Prisma.SlotWhereInput = {
        status: q.status,
        doctorId: q.doctorId,
        startsAt: { gte: q.from ?? new Date(), lte: q.to },
        doctor: q.specialty ? { specialty: q.specialty } : undefined,
      };
      const [total, rows] = await prisma.$transaction([
        prisma.slot.count({ where }),
        prisma.slot.findMany({
          where,
          include: slotInclude,
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
        }),
      ]);
      const result = {
        items: rows.map(mapSlot),
        meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) },
      };
      cache.set(key, result);
      reply.header('x-cache', cache.enabled ? 'MISS' : 'BYPASS');
      return result;
    },
  );

  app.post(
    '/slots',
    {
      preHandler: requireRole('DOCTOR', 'ADMIN'),
      schema: {
        tags: ['slots'],
        summary: 'Создать серию слотов расписания (врач — себе, админ — любому врачу)',
        body: CreateSlotsBody,
        response: { 201: z.array(SlotOut), 400: ErrorSchema, 403: ErrorSchema, 409: ErrorSchema },
      },
    },
    async (req, reply) => {
      const b = req.body;
      let doctorId: string;
      if (req.user.role === 'DOCTOR') {
        const me = await prisma.doctorProfile.findUnique({ where: { userId: req.user.sub } });
        if (!me) throw forbidden('Профиль врача не найден');
        if (b.doctorId && b.doctorId !== me.id) throw forbidden('Врач может управлять только своим расписанием');
        doctorId = me.id;
      } else {
        if (!b.doctorId) throw badRequest('Для администратора поле doctorId обязательно');
        const d = await prisma.doctorProfile.findUnique({ where: { id: b.doctorId } });
        if (!d) throw notFound('Врач не найден');
        doctorId = d.id;
      }
      const ms = b.durationMin * 60_000;
      const ranges = Array.from({ length: b.count }, (_, i) => {
        const s = new Date(b.startsAt.getTime() + i * ms);
        return { startsAt: s, endsAt: new Date(s.getTime() + ms) };
      });
      const last = ranges[ranges.length - 1]!.endsAt;
      const created = await prisma.$transaction(async (tx) => {
        // Проверка пересечения с существующими слотами врача (не только точного совпадения начала).
        const overlap = await tx.slot.findFirst({
          where: { doctorId, status: { not: 'BLOCKED' }, startsAt: { lt: last }, endsAt: { gt: b.startsAt } },
        });
        if (overlap) throw conflict('Слоты пересекаются с существующим расписанием врача');
        const out = [];
        for (const r of ranges) {
          out.push(await tx.slot.create({ data: { doctorId, ...r }, include: slotInclude }));
        }
        await audit(tx, req.user.sub, 'slot.create', 'Slot', undefined, { doctorId, count: b.count });
        return out;
      });
      cache.clear();
      return reply.code(201).send(created.map(mapSlot));
    },
  );

  app.delete(
    '/slots/:id',
    {
      preHandler: requireRole('DOCTOR', 'ADMIN'),
      schema: {
        tags: ['slots'],
        summary: 'Заблокировать свободный слот',
        params: IdParam,
        response: { 204: z.null(), 403: ErrorSchema, 404: ErrorSchema, 409: ErrorSchema },
      },
    },
    async (req, reply) => {
      const slot = await prisma.slot.findUnique({ where: { id: req.params.id }, include: { doctor: true } });
      if (!slot) throw notFound('Слот не найден');
      if (req.user.role === 'DOCTOR' && slot.doctor.userId !== req.user.sub) throw forbidden();
      await prisma.$transaction(async (tx) => {
        const r = await tx.slot.updateMany({ where: { id: slot.id, status: 'OPEN' }, data: { status: 'BLOCKED' } });
        if (r.count === 0) throw conflict('Можно заблокировать только свободный слот');
        await audit(tx, req.user.sub, 'slot.block', 'Slot', slot.id);
      });
      cache.clear();
      return reply.code(204).send(null);
    },
  );
};
