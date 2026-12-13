import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { createUser, loginAs, makeApp, prisma, resetDb } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(resetDb);

describe('Аутентификация', () => {
  it('регистрация создаёт PATIENT и ставит httpOnly SameSite=Strict cookie', async () => {
    const res = await request(app.server)
      .post('/api/auth/register')
      .send({ email: 'New@Test.local', password: 'Secret123!', fullName: 'Новый Пациент', role: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('PATIENT'); // попытка повысить роль через тело игнорируется
    expect(res.body.email).toBe('new@test.local');
    expect(res.body).not.toHaveProperty('passwordHash');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/access_token=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it('невалидный email и короткий пароль -> 400 VALIDATION_ERROR', async () => {
    const res = await request(app.server)
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: '123', fullName: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(2);
  });

  it('повторная регистрация того же email -> 409', async () => {
    const u = await createUser('PATIENT');
    const res = await request(app.server)
      .post('/api/auth/register')
      .send({ email: u.email, password: 'Secret123!', fullName: 'Дубликат' });
    expect(res.status).toBe(409);
  });

  it('неверный пароль -> 401 и запись в журнал аудита', async () => {
    const u = await createUser('PATIENT');
    const res = await request(app.server).post('/api/auth/login').send({ email: u.email, password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Неверный email или пароль');
    expect(await prisma.auditLog.count({ where: { action: 'auth.login_failed' } })).toBe(1);
  });

  it('защищённый маршрут без cookie -> 401', async () => {
    const res = await request(app.server).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('подделанный JWT -> 401', async () => {
    const forged =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ4Iiwicm9sZSI6IkFETUlOIn0.c2lnbmF0dXJlLWlzLWZha2U';
    const res = await request(app.server).get('/api/admin/users').set('Cookie', `access_token=${forged}`);
    expect(res.status).toBe(401);
  });

  it('logout очищает cookie, /me возвращает текущего пользователя до выхода', async () => {
    const { agent, email } = await loginAs(app, 'PATIENT');
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);
    await agent.post('/api/auth/logout').expect(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});
