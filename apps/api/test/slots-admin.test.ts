import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { createSlot, loginAs, makeApp, prisma, resetDb } from './helpers.js';
import { TtlCache } from '../src/lib/cache.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(resetDb);

const future = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('Расписание', () => {
  it('пациент не может создавать слоты -> 403', async () => {
    const p = await loginAs(app, 'PATIENT');
    const res = await p.agent.post('/api/slots').send({ startsAt: future(48), count: 2 });
    expect(res.status).toBe(403);
  });

  it('врач создаёт серию слотов; пересекающаяся серия -> 409; слот в прошлом -> 400', async () => {
    const d = await loginAs(app, 'DOCTOR');
    const start = future(72);
    const ok = await d.agent.post('/api/slots').send({ startsAt: start, count: 4, durationMin: 30 });
    expect(ok.status).toBe(201);
    expect(ok.body).toHaveLength(4);
    const overlap = await d.agent
      .post('/api/slots')
      .send({ startsAt: new Date(Date.parse(start) + 45 * 60_000).toISOString(), count: 1 });
    expect(overlap.status).toBe(409);
    const past = await d.agent.post('/api/slots').send({ startsAt: future(-5) });
    expect(past.status).toBe(400);
  });

  it('врач не может блокировать слот другого врача -> 403', async () => {
    const d1 = await loginAs(app, 'DOCTOR');
    const d2 = await loginAs(app, 'DOCTOR');
    const slot = await createSlot(d1.user.doctorProfile!.id);
    expect((await d2.agent.delete(`/api/slots/${slot.id}`)).status).toBe(403);
    expect((await d1.agent.delete(`/api/slots/${slot.id}`)).status).toBe(204);
  });

  it('поиск слотов: фильтр по специальности и пагинация', async () => {
    const d1 = await loginAs(app, 'DOCTOR', 'Кардиолог');
    const d2 = await loginAs(app, 'DOCTOR', 'Невролог');
    for (let i = 0; i < 5; i++) await createSlot(d1.user.doctorProfile!.id, 24 + i);
    await createSlot(d2.user.doctorProfile!.id, 30);
    const res = await d1.agent.get('/api/slots').query({ specialty: 'Кардиолог', pageSize: 2, page: 2 });
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.meta).toEqual({ page: 2, pageSize: 2, total: 5, totalPages: 3 });
    expect(res.body.items.every((s: { doctor: { specialty: string } }) => s.doctor.specialty === 'Кардиолог')).toBe(
      true,
    );
  });

  it('некорректный диапазон дат и pageSize > 100 -> 400', async () => {
    const p = await loginAs(app, 'PATIENT');
    expect((await p.agent.get('/api/slots').query({ from: future(10), to: future(1) })).status).toBe(400);
    expect((await p.agent.get('/api/slots').query({ pageSize: 1000 })).status).toBe(400);
  });
});

describe('Администрирование и эксплуатация', () => {
  it('пациент и врач не имеют доступа к /admin -> 403', async () => {
    const p = await loginAs(app, 'PATIENT');
    const d = await loginAs(app, 'DOCTOR');
    expect((await p.agent.get('/api/admin/users')).status).toBe(403);
    expect((await d.agent.get('/api/admin/audit-logs')).status).toBe(403);
  });

  it('блокировка пользователя админом сразу аннулирует его сессию', async () => {
    const admin = await loginAs(app, 'ADMIN');
    const p = await loginAs(app, 'PATIENT');
    expect((await p.agent.get('/api/auth/me')).status).toBe(200);
    const r = await admin.agent.patch(`/api/admin/users/${p.user.id}`).send({ isActive: false });
    expect(r.status).toBe(200);
    expect((await p.agent.get('/api/auth/me')).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'admin.user_block' } })).toBe(1);
  });

  it('админ создаёт врача и видит статистику', async () => {
    const admin = await loginAs(app, 'ADMIN');
    const res = await admin.agent
      .post('/api/admin/doctors')
      .send({
        email: 'newdoc@test.local',
        password: 'Doctor123!',
        fullName: 'Новый Врач',
        specialty: 'ЛОР',
        room: '7',
      });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('DOCTOR');
    const stats = await admin.agent.get('/api/admin/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.users.DOCTOR).toBe(1);
  });

  it('health check отвечает 200 и неизвестный маршрут -> 404 в едином формате', async () => {
    expect((await request(app.server).get('/health/live')).status).toBe(200);
    expect((await request(app.server).get('/health/ready')).status).toBe(200);
    const h = await request(app.server).get('/health');
    expect(h.status).toBe(200);
    expect(h.body).toMatchObject({ status: 'ok', db: 'up' });
    const nf = await request(app.server).get('/api/unknown');
    expect(nf.status).toBe(404);
    expect(nf.body.error.code).toBe('NOT_FOUND');
  });

  it('OpenAPI-спецификация содержит основные маршруты', async () => {
    const res = await request(app.server).get('/docs/json');
    expect(res.status).toBe(200);
    const paths = Object.keys(res.body.paths);
    expect(paths).toEqual(
      expect.arrayContaining(['/api/auth/login', '/api/slots', '/api/appointments', '/api/admin/users']),
    );
    expect(paths.length).toBeGreaterThanOrEqual(15);
  });
});

describe('TtlCache (unit)', () => {
  it('возвращает значение до истечения TTL и забывает после', async () => {
    const c = new TtlCache<number>(30);
    c.set('a', 1);
    expect(c.get('a')).toBe(1);
    await new Promise((r) => setTimeout(r, 40));
    expect(c.get('a')).toBeUndefined();
  });

  it('с TTL=0 кэш выключен, при переполнении вытесняется самый старый ключ', () => {
    const off = new TtlCache<number>(0);
    off.set('a', 1);
    expect(off.get('a')).toBeUndefined();
    const small = new TtlCache<number>(10_000, 2);
    small.set('a', 1);
    small.set('b', 2);
    small.set('c', 3);
    expect(small.get('a')).toBeUndefined();
    expect(small.get('c')).toBe(3);
  });
});
