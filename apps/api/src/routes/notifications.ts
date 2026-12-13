import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { notFound } from '../lib/errors.js';
import { bus, type NotificationEvent } from '../lib/events.js';
import { authenticate } from '../plugins/auth.js';
import { ErrorSchema, IdParam } from '../schemas.js';

const NotificationOut = z.object({
  id: z.string(),
  type: z.string(),
  message: z.string(),
  channel: z.string(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/notifications',
    {
      preHandler: authenticate,
      schema: {
        tags: ['notifications'],
        summary: 'Последние уведомления пользователя',
        querystring: z.object({ unread: z.enum(['true', 'false']).optional() }),
        response: { 200: z.object({ items: z.array(NotificationOut), unreadCount: z.number() }) },
      },
    },
    async (req) => {
      const userId = req.user.sub;
      const [items, unreadCount] = await Promise.all([
        prisma.notification.findMany({
          where: { userId, readAt: req.query.unread === 'true' ? null : undefined },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.notification.count({ where: { userId, readAt: null } }),
      ]);
      return {
        items: items.map((n) => ({
          ...n,
          readAt: n.readAt?.toISOString() ?? null,
          createdAt: n.createdAt.toISOString(),
        })),
        unreadCount,
      };
    },
  );

  app.patch(
    '/notifications/:id/read',
    {
      preHandler: authenticate,
      schema: {
        tags: ['notifications'],
        summary: 'Отметить уведомление прочитанным',
        params: IdParam,
        response: { 204: z.null(), 404: ErrorSchema },
      },
    },
    async (req, reply) => {
      const r = await prisma.notification.updateMany({
        where: { id: req.params.id, userId: req.user.sub },
        data: { readAt: new Date() },
      });
      if (r.count === 0) throw notFound('Уведомление не найдено');
      return reply.code(204).send(null);
    },
  );

  // Server-Sent Events: браузерный EventSource сам переподключается; heartbeat каждые 25 с
  // держит соединение через прокси. После переподключения клиент перечитывает /notifications.
  app.get(
    '/notifications/stream',
    {
      preHandler: authenticate,
      schema: { tags: ['notifications'], summary: 'SSE-поток уведомлений (text/event-stream)' },
    },
    (req, reply) => {
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      res.write(`event: ready\ndata: {}\n\n`);
      const channel = `user:${req.user.sub}`;
      const onEvent = (evt: NotificationEvent) => {
        res.write(`id: ${evt.id}\nevent: notification\ndata: ${JSON.stringify(evt)}\n\n`);
      };
      bus.on(channel, onEvent);
      const hb = setInterval(() => res.write(': heartbeat\n\n'), 25_000);
      req.raw.on('close', () => {
        clearInterval(hb);
        bus.off(channel, onEvent);
      });
    },
  );
};
