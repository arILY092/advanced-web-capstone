import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { NotificationOutbox } from '../lib/notify.js';
import { authenticate, requireRole, type JwtUser } from '../plugins/auth.js';
import { AppointmentOut, ErrorSchema, IdParam, PageQuery, paged } from '../schemas.js';
import { appointmentInclude, mapAppointment } from '../lib/mappers.js';
import type { TtlCache } from '../lib/cache.js';

const CreateBody = z.object({
  slotId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});
const ListQuery = PageQuery.extend({ status: z.enum(['BOOKED', 'CANCELLED', 'COMPLETED']).optional() });

const CANCEL_WINDOW_MS = 2 * 60 * 60 * 1000;
const fmt = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

// Правило видимости записи: пациент — свои, врач — к себе, админ — все.
async function scopeFor(user: JwtUser): Promise<Prisma.AppointmentWhereInput> {
  if (user.role === 'ADMIN') return {};
  if (user.role === 'PATIENT') return { patientId: user.sub };
  const doc = await prisma.doctorProfile.findUnique({ where: { userId: user.sub } });
  return { slot: { doctorId: doc?.id ?? '00000000-0000-0000-0000-000000000000' } };
}

export const appointmentRoutes: FastifyPluginAsyncZod<{ cache: TtlCache<unknown> }> = async (app, { cache }) => {
  app.post(
    '/appointments',
    {
      preHandler: requireRole('PATIENT'),
      schema: {
        tags: ['appointments'],
        summary: 'Записаться на слот (атомарно, защита от двойного бронирования)',
        body: CreateBody,
        response: { 201: AppointmentOut, 400: ErrorSchema, 403: ErrorSchema, 404: ErrorSchema, 409: ErrorSchema },
      },
    },
    async (req, reply) => {
      const { slotId, reason } = req.body;
      const outbox = new NotificationOutbox();
      let appt;
      try {
        appt = await prisma.$transaction(async (tx) => {
          const slot = await tx.slot.findUnique({ where: { id: slotId }, include: { doctor: true } });
          if (!slot) throw notFound('Слот не найден');
          if (slot.startsAt <= new Date()) throw badRequest('Нельзя записаться на прошедшее время');
          // Пациент не может быть записан к двум врачам на пересекающееся время.
          const clash = await tx.appointment.findFirst({
            where: {
              patientId: req.user.sub,
              status: 'BOOKED',
              slot: { startsAt: { lt: slot.endsAt }, endsAt: { gt: slot.startsAt } },
            },
          });
          if (clash) throw conflict('У вас уже есть запись на это время');
          // Условное обновление: только один конкурентный запрос переведёт OPEN -> BOOKED.
          const upd = await tx.slot.updateMany({ where: { id: slotId, status: 'OPEN' }, data: { status: 'BOOKED' } });
          if (upd.count === 0) throw conflict('Слот уже занят или недоступен');
          const a = await tx.appointment.create({
            data: { slotId, patientId: req.user.sub, reason },
            include: appointmentInclude,
          });
          await outbox.add(
            tx,
            req.user.sub,
            'appointment.booked',
            `Вы записаны к врачу ${a.slot.doctor.user.fullName} на ${fmt(slot.startsAt)}`,
          );
          await outbox.add(
            tx,
            slot.doctor.userId,
            'appointment.booked',
            `Новая запись: ${a.patient.fullName} на ${fmt(slot.startsAt)}`,
          );
          await audit(tx, req.user.sub, 'appointment.create', 'Appointment', a.id, { slotId });
          return a;
        });
      } catch (e) {
        // Последний рубеж: частичный уникальный индекс в БД.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw conflict('Слот уже занят');
        }
        throw e;
      }
      outbox.flush((m) => req.log.info(m));
      cache.clear();
      return reply.code(201).send(mapAppointment(appt));
    },
  );

  app.get(
    '/appointments',
    {
      preHandler: authenticate,
      schema: {
        tags: ['appointments'],
        summary: 'Список записей (с учётом роли) с фильтром по статусу и пагинацией',
        querystring: ListQuery,
        response: { 200: paged(AppointmentOut), 401: ErrorSchema },
      },
    },
    async (req) => {
      const q = req.query;
      const where: Prisma.AppointmentWhereInput = { ...(await scopeFor(req.user)), status: q.status };
      const [total, rows] = await prisma.$transaction([
        prisma.appointment.count({ where }),
        prisma.appointment.findMany({
          where,
          include: appointmentInclude,
          orderBy: { slot: { startsAt: 'asc' } },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
        }),
      ]);
      return {
        items: rows.map(mapAppointment),
        meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) },
      };
    },
  );

  app.get(
    '/appointments/:id',
    {
      preHandler: authenticate,
      schema: {
        tags: ['appointments'],
        summary: 'Получить запись по id',
        params: IdParam,
        response: { 200: AppointmentOut, 404: ErrorSchema },
      },
    },
    async (req) => {
      // Чужая запись возвращает 404, а не 403 — не раскрываем существование ресурса (защита от IDOR).
      const a = await prisma.appointment.findFirst({
        where: { id: req.params.id, ...(await scopeFor(req.user)) },
        include: appointmentInclude,
      });
      if (!a) throw notFound('Запись не найдена');
      return mapAppointment(a);
    },
  );

  const transition =
    (target: 'CANCELLED' | 'COMPLETED') =>
    async (req: import('fastify').FastifyRequest<{ Params: { id: string } }>) => {
      const outbox = new NotificationOutbox();
      const a = await prisma.$transaction(async (tx) => {
        const scope = await scopeFor(req.user);
        const cur = await tx.appointment.findFirst({
          where: { id: req.params.id, ...scope },
          include: { slot: { include: { doctor: true } } },
        });
        if (!cur) throw notFound('Запись не найдена');
        if (target === 'COMPLETED' && req.user.role === 'PATIENT') throw forbidden();
        // Бизнес-правило: пациент отменяет не позднее чем за 2 часа до приёма.
        if (
          target === 'CANCELLED' &&
          req.user.role === 'PATIENT' &&
          cur.slot.startsAt.getTime() - Date.now() < CANCEL_WINDOW_MS
        ) {
          throw badRequest('Отменить запись можно не позднее чем за 2 часа до приёма');
        }
        const upd = await tx.appointment.updateMany({
          where: { id: cur.id, status: 'BOOKED' },
          data: { status: target, cancelledAt: target === 'CANCELLED' ? new Date() : undefined },
        });
        if (upd.count === 0) throw conflict(`Запись в статусе ${cur.status} нельзя изменить`);
        if (target === 'CANCELLED') {
          await tx.slot.update({ where: { id: cur.slotId }, data: { status: 'OPEN' } });
        }
        const msg =
          target === 'CANCELLED'
            ? `Запись на ${fmt(cur.slot.startsAt)} отменена`
            : `Приём ${fmt(cur.slot.startsAt)} завершён`;
        const type = target === 'CANCELLED' ? 'appointment.cancelled' : 'appointment.completed';
        await outbox.add(tx, cur.patientId, type, msg);
        await outbox.add(tx, cur.slot.doctor.userId, type, msg);
        await audit(tx, req.user.sub, type.replace('appointment.', 'appointment.'), 'Appointment', cur.id, {
          by: req.user.role,
        });
        return tx.appointment.findUniqueOrThrow({ where: { id: cur.id }, include: appointmentInclude });
      });
      outbox.flush((m) => req.log.info(m));
      cache.clear();
      return mapAppointment(a);
    };

  app.patch(
    '/appointments/:id/cancel',
    {
      preHandler: authenticate,
      schema: {
        tags: ['appointments'],
        summary: 'Отменить запись (пациент — свою до начала, врач — к себе, админ — любую)',
        params: IdParam,
        response: { 200: AppointmentOut, 400: ErrorSchema, 404: ErrorSchema, 409: ErrorSchema },
      },
    },
    transition('CANCELLED'),
  );

  app.patch(
    '/appointments/:id/complete',
    {
      preHandler: requireRole('DOCTOR', 'ADMIN'),
      schema: {
        tags: ['appointments'],
        summary: 'Отметить приём как завершённый (врач/админ)',
        params: IdParam,
        response: { 200: AppointmentOut, 403: ErrorSchema, 404: ErrorSchema, 409: ErrorSchema },
      },
    },
    transition('COMPLETED'),
  );
};
