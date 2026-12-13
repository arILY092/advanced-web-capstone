import type { Appointment, DoctorProfile, Slot, User } from '@prisma/client';

export type SlotWithDoctor = Slot & { doctor: DoctorProfile & { user: Pick<User, 'fullName'> } };

export function mapSlot(s: SlotWithDoctor) {
  return {
    id: s.id,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    status: s.status,
    doctor: {
      id: s.doctor.id,
      fullName: s.doctor.user.fullName,
      specialty: s.doctor.specialty,
      room: s.doctor.room,
    },
  };
}

export function mapAppointment(
  a: Appointment & { slot: SlotWithDoctor; patient: Pick<User, 'id' | 'fullName'> },
) {
  return {
    id: a.id,
    status: a.status,
    reason: a.reason,
    createdAt: a.createdAt.toISOString(),
    cancelledAt: a.cancelledAt ? a.cancelledAt.toISOString() : null,
    patient: { id: a.patient.id, fullName: a.patient.fullName },
    slot: mapSlot(a.slot),
  };
}

export const slotInclude = { doctor: { include: { user: { select: { fullName: true } } } } } as const;
export const appointmentInclude = {
  slot: { include: slotInclude },
  patient: { select: { id: true, fullName: true } },
} as const;
