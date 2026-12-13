import argon2 from 'argon2';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { prisma } from '../src/lib/prisma.js';

export { prisma };

export async function makeApp(): Promise<FastifyInstance> {
  const app = await buildApp(loadConfig());
  await app.ready();
  return app as unknown as FastifyInstance;
}

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "Notification","AuditLog","Appointment","Slot","DoctorProfile","User" CASCADE',
  );
}

let counter = 0;
const PASSWORD = 'Passw0rd!x';
let cachedHash: string | undefined;

export async function createUser(role: 'PATIENT' | 'DOCTOR' | 'ADMIN', specialty = 'Терапевт') {
  cachedHash ??= await argon2.hash(PASSWORD);
  const email = `${role.toLowerCase()}${++counter}@test.local`;
  const user = await prisma.user.create({
    data: {
      email,
      fullName: `${role} ${counter}`,
      role,
      passwordHash: cachedHash,
      doctorProfile: role === 'DOCTOR' ? { create: { specialty, room: '1' } } : undefined,
    },
    include: { doctorProfile: true },
  });
  return { user, email, password: PASSWORD };
}

/** Возвращает supertest-агента с установленной cookie после логина. */
export async function loginAs(app: FastifyInstance, role: 'PATIENT' | 'DOCTOR' | 'ADMIN', specialty?: string) {
  const u = await createUser(role, specialty);
  const agent = request.agent(app.server);
  const res = await agent.post('/api/auth/login').send({ email: u.email, password: u.password });
  if (res.status !== 200) throw new Error(`login failed ${res.status}`);
  return { agent, ...u };
}

export async function createSlot(doctorProfileId: string, hoursFromNow = 24, durationMin = 30) {
  const startsAt = new Date(Date.now() + hoursFromNow * 3_600_000);
  startsAt.setUTCSeconds(0, 0);
  return prisma.slot.create({
    data: { doctorId: doctorProfileId, startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) },
  });
}
