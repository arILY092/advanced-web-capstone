/* Синтетические данные (никаких реальных персональных/медицинских данных).
 * SEED_SCALE=bench создаёт большой объём слотов для нагрузочных замеров. */
import { PrismaClient, type Prisma } from '@prisma/client';
import argon2 from 'argon2';

const prisma = new PrismaClient();
const SPECIALTIES = ['Терапевт', 'Кардиолог', 'Невролог', 'Педиатр', 'Офтальмолог', 'Дерматолог', 'Хирург', 'ЛОР'];
const bench = process.env.SEED_SCALE === 'bench';
const DOCTORS = bench ? 400 : 8;
const DAYS = bench ? 120 : 14;

async function main() {
  await prisma.$transaction([
    prisma.notification.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.appointment.deleteMany(),
    prisma.slot.deleteMany(),
    prisma.doctorProfile.deleteMany(),
    prisma.user.deleteMany(),
  ]);
  const hash = (p: string) => argon2.hash(p, { type: argon2.argon2id });

  await prisma.user.create({
    data: {
      email: 'admin@clinic.local',
      fullName: 'Администратор Демо',
      role: 'ADMIN',
      passwordHash: await hash('Admin123!'),
    },
  });
  const patient = await prisma.user.create({
    data: {
      email: 'patient@clinic.local',
      fullName: 'Пациент Демо',
      role: 'PATIENT',
      passwordHash: await hash('Patient123!'),
    },
  });
  for (let i = 2; i <= 5; i++) {
    await prisma.user.create({
      data: {
        email: `patient${i}@clinic.local`,
        fullName: `Пациент ${i}`,
        role: 'PATIENT',
        passwordHash: await hash('Patient123!'),
      },
    });
  }

  const doctorHash = await hash('Doctor123!');
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  let slotCount = 0;
  for (let d = 0; d < DOCTORS; d++) {
    const specialty = SPECIALTIES[d % SPECIALTIES.length]!;
    const user = await prisma.user.create({
      data: {
        email: d === 0 ? 'doctor@clinic.local' : `doctor${d + 1}@clinic.local`,
        fullName: `Врач ${d + 1} (${specialty})`,
        role: 'DOCTOR',
        passwordHash: doctorHash,
        doctorProfile: { create: { specialty, room: String(100 + d), bio: 'Синтетический профиль для демонстрации' } },
      },
      include: { doctorProfile: true },
    });
    const slots: Prisma.SlotCreateManyInput[] = [];
    for (let day = 1; day <= DAYS; day++) {
      // приём 09:00–13:00 UTC, слоты по 30 минут
      for (let k = 0; k < 8; k++) {
        const startsAt = new Date(today.getTime() + day * 86_400_000 + (9 * 60 + k * 30) * 60_000);
        slots.push({ doctorId: user.doctorProfile!.id, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000) });
      }
    }
    await prisma.slot.createMany({ data: slots });
    slotCount += slots.length;
  }

  // Несколько демонстрационных записей пациента
  const firstSlots = await prisma.slot.findMany({
    orderBy: { startsAt: 'asc' },
    take: 2,
    where: { doctor: { specialty: 'Терапевт' } },
  });
  for (const s of firstSlots.slice(0, 1)) {
    await prisma.slot.update({ where: { id: s.id }, data: { status: 'BOOKED' } });
    await prisma.appointment.create({ data: { slotId: s.id, patientId: patient.id, reason: 'Плановый осмотр' } });
  }
  await prisma.$executeRawUnsafe('ANALYZE');
  // eslint-disable-next-line no-console
  console.log(`Seed готов: врачей=${DOCTORS}, слотов=${slotCount}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
