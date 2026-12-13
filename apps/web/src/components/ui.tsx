import type { ReactNode } from 'react';
import { ApiError } from '../api/client';

// Переиспользуемые состояния загрузки/ошибки/пустоты и пагинация.
export function Loading({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <p className="muted" role="status" aria-live="polite">
      {label}
    </p>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError ? error.message : 'Не удалось связаться с сервером';
  return (
    <div className="alert error" role="alert">
      {msg}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Pager({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pager" aria-label="Пагинация">
      <button onClick={() => onChange(page - 1)} disabled={page <= 1}>
        ← Назад
      </button>
      <span>
        Стр. {page} из {totalPages}
      </span>
      <button onClick={() => onChange(page + 1)} disabled={page >= totalPages}>
        Вперёд →
      </button>
    </nav>
  );
}

const statusRu: Record<string, string> = {
  BOOKED: 'Записан',
  CANCELLED: 'Отменена',
  COMPLETED: 'Завершена',
  OPEN: 'Свободен',
  BLOCKED: 'Заблокирован',
};
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${status.toLowerCase()}`}>{statusRu[status] ?? status}</span>;
}
