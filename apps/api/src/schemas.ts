import { z } from 'zod';

// Общие Zod-схемы: используются и для валидации, и для генерации OpenAPI.
export const ErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
});

export const RoleEnum = z.enum(['PATIENT', 'DOCTOR', 'ADMIN']);
export const IdParam = z.object({ id: z.string().uuid() });

export const PageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const UserPublic = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string(),
  role: RoleEnum,
  isActive: z.boolean(),
  doctorProfileId: z.string().nullable().optional(),
});

export const pageMeta = z.object({
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
  totalPages: z.number(),
});

export function paged<T extends z.ZodTypeAny>(item: T) {
  return z.object({ items: z.array(item), meta: pageMeta });
}

export const SlotOut = z.object({
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.enum(['OPEN', 'BOOKED', 'BLOCKED']),
  doctor: z.object({ id: z.string(), fullName: z.string(), specialty: z.string(), room: z.string() }),
});

export const AppointmentOut = z.object({
  id: z.string(),
  status: z.enum(['BOOKED', 'CANCELLED', 'COMPLETED']),
  reason: z.string(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable(),
  patient: z.object({ id: z.string(), fullName: z.string() }),
  slot: SlotOut,
});
