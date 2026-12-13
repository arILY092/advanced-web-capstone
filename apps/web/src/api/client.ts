// Тонкий типизированный клиент поверх fetch. Cookie отправляется автоматически (same-origin).
export type Role = 'PATIENT' | 'DOCTOR' | 'ADMIN';
export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  doctorProfileId?: string | null;
}
export interface Doctor {
  id: string;
  fullName: string;
  specialty: string;
  room: string;
}
export interface Slot {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'OPEN' | 'BOOKED' | 'BLOCKED';
  doctor: Doctor;
}
export interface Appointment {
  id: string;
  status: 'BOOKED' | 'CANCELLED' | 'COMPLETED';
  reason: string;
  createdAt: string;
  cancelledAt: string | null;
  patient: { id: string; fullName: string };
  slot: Slot;
}
export interface Page<T> {
  items: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}
export interface Notification {
  id: string;
  type: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: init.body ? { 'Content-Type': 'application/json', ...init.headers } : init.headers,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      body?.error?.code ?? 'ERROR',
      body?.error?.message ?? `HTTP ${res.status}`,
      body?.error?.details,
    );
  }
  return body as T;
}

export const qs = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(o)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
