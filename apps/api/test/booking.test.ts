import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { createSlot, loginAs, makeApp, prisma, resetDb } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(resetDb);

async function setup() {
  const doctor = await loginAs(app, 'DOCTOR');
  const slot = await createSlot(doctor.user.doctorProfile!.id);
  const patient = await loginAs(app, 'PATIENT');
  return { doctor, slot, patient };
}

describe('Бронирование и конфликты', () => {
  it('пациент записывается: 201, слот BOOKED, уведомления пациенту и врачу', async () => {
    const { doctor, slot, patient } = await setup();
    const res = await patient.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Боль в горле' });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('BOOKED');
    expect((await prisma.slot.findUniqueOrThrow({ where: { id: slot.id } })).status).toBe('BOOKED');
    expect(await prisma.notification.count({ where: { userId: patient.user.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: doctor.user.id } })).toBe(1);
  });

  it('повторная запись на занятый слот -> 409', async () => {
    const { slot, patient } = await setup();
    await patient.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Первый' }).expect(201);
    const other = await loginAs(app, 'PATIENT');
    const res = await other.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Второй' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('гонка: 10 одновременных запросов на один слот -> ровно один 201', async () => {
    const { slot } = await setup();
    const agents = await Promise.all(Array.from({ length: 10 }, () => loginAs(app, 'PATIENT')));
    const results = await Promise.all(
      agents.map((a) => a.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Гонка' })),
    );
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(9);
    expect(await prisma.appointment.count({ where: { slotId: slot.id } })).toBe(1);
  });

  it('уникальный частичный индекс БД не даёт вставить вторую активную запись напрямую', async () => {
    const { slot, patient } = await setup();
    await prisma.appointment.create({ data: { slotId: slot.id, patientId: patient.user.id, reason: 'A' } });
    await expect(
      prisma.appointment.create({ data: { slotId: slot.id, patientId: patient.user.id, reason: 'B' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('пациент не может иметь две записи на пересекающееся время -> 409', async () => {
    const { slot, patient } = await setup();
    const doc2 = await loginAs(app, 'DOCTOR', 'Кардиолог');
    const sameTime = await prisma.slot.create({
      data: { doctorId: doc2.user.doctorProfile!.id, startsAt: slot.startsAt, endsAt: slot.endsAt },
    });
    await patient.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Первый' }).expect(201);
    const res = await patient.agent.post('/api/appointments').send({ slotId: sameTime.id, reason: 'Второй' });
    expect(res.status).toBe(409);
  });

  it('невалидный slotId и пустая причина -> 400', async () => {
    const { patient } = await setup();
    const res = await patient.agent.post('/api/appointments').send({ slotId: 'abc', reason: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('несуществующий слот -> 404', async () => {
    const { patient } = await setup();
    const res = await patient.agent
      .post('/api/appointments')
      .send({ slotId: '11111111-1111-4111-8111-111111111111', reason: 'Проверка' });
    expect(res.status).toBe(404);
  });

  it('врач не может записываться как пациент -> 403', async () => {
    const { doctor, slot } = await setup();
    const res = await doctor.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Я врач' });
    expect(res.status).toBe(403);
  });

  it('пациент видит только свои записи; чужая запись -> 404 (IDOR)', async () => {
    const { slot, patient } = await setup();
    const created = await patient.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Моё' });
    const stranger = await loginAs(app, 'PATIENT');
    expect((await stranger.agent.get(`/api/appointments/${created.body.id}`)).status).toBe(404);
    const list = await stranger.agent.get('/api/appointments');
    expect(list.body.meta.total).toBe(0);
    expect((await patient.agent.get('/api/appointments')).body.meta.total).toBe(1);
  });

  it('отмена возвращает слот в OPEN; повторная отмена -> 409; пациент не может завершить приём', async () => {
    const { slot, patient, doctor } = await setup();
    const a = await patient.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Отмена' });
    expect((await patient.agent.patch(`/api/appointments/${a.body.id}/complete`)).status).toBe(403);
    const c = await patient.agent.patch(`/api/appointments/${a.body.id}/cancel`);
    expect(c.status).toBe(200);
    expect(c.body.status).toBe('CANCELLED');
    expect((await prisma.slot.findUniqueOrThrow({ where: { id: slot.id } })).status).toBe('OPEN');
    expect((await patient.agent.patch(`/api/appointments/${a.body.id}/cancel`)).status).toBe(409);
    // после отмены слот снова доступен
    const again = await patient.agent.post('/api/appointments').send({ slotId: slot.id, reason: 'Снова' });
    expect(again.status).toBe(201);
    const done = await doctor.agent.patch(`/api/appointments/${again.body.id}/complete`);
    expect(done.body.status).toBe('COMPLETED');
  });
});

describe('Правило отмены', () => {
  it('пациент не может отменить запись менее чем за 2 часа; врач может', async () => {
    const doctor = await loginAs(app, 'DOCTOR');
    const soon = await createSlot(doctor.user.doctorProfile!.id, 1);
    const patient = await loginAs(app, 'PATIENT');
    const a = await patient.agent.post('/api/appointments').send({ slotId: soon.id, reason: 'Скоро' });
    expect(a.status).toBe(201);
    const res = await patient.agent.patch(`/api/appointments/${a.body.id}/cancel`);
    expect(res.status).toBe(400);
    expect(res.body.error.requestId).toBeTruthy();
    expect((await doctor.agent.patch(`/api/appointments/${a.body.id}/cancel`)).status).toBe(200);
  });
});
