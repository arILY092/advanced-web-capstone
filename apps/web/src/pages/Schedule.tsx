import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, qs, type Doctor, type Page, type Slot } from '../api/client';
import { useAuth } from '../auth';
import { Empty, ErrorBox, Loading, Pager, StatusBadge } from '../components/ui';

// Страница врача/администратора: создание серии слотов и управление расписанием.
export default function SchedulePage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';
  const doctors = useQuery({ queryKey: ['doctors'], queryFn: () => api<Doctor[]>('/doctors') });
  const [doctorId, setDoctorId] = useState('');
  const effectiveDoctor = isAdmin ? doctorId : (user?.doctorProfileId ?? '');
  const [startsAt, setStartsAt] = useState('');
  const [count, setCount] = useState(4);
  const [durationMin, setDuration] = useState(30);
  const [status, setStatus] = useState<'OPEN' | 'BOOKED' | 'BLOCKED'>('OPEN');
  const [page, setPage] = useState(1);

  const slots = useQuery({
    queryKey: ['slots', 'schedule', effectiveDoctor, status, page],
    queryFn: () => api<Page<Slot>>(`/slots?${qs({ doctorId: effectiveDoctor, status, page, pageSize: 15 })}`),
    enabled: !!effectiveDoctor,
  });
  const create = useMutation({
    mutationFn: () =>
      api<Slot[]>('/slots', {
        method: 'POST',
        body: JSON.stringify({
          doctorId: isAdmin ? doctorId : undefined,
          startsAt: new Date(startsAt).toISOString(),
          count,
          durationMin,
        }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['slots'] }),
  });
  const block = useMutation({
    mutationFn: (id: string) => api(`/slots/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['slots'] }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <section>
      <h1>Расписание</h1>
      {isAdmin && (
        <label>
          Врач
          <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} required>
            <option value="">— выберите —</option>
            {doctors.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>
        </label>
      )}
      <form className="card filters" onSubmit={submit} aria-label="Создание слотов">
        <label>
          Начало
          <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
        </label>
        <label>
          Кол-во слотов
          <input type="number" min={1} max={48} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </label>
        <label>
          Длительность, мин
          <input
            type="number"
            min={10}
            max={240}
            step={5}
            value={durationMin}
            onChange={(e) => setDuration(Number(e.target.value))}
          />
        </label>
        <button type="submit" disabled={create.isPending || !effectiveDoctor}>
          Создать слоты
        </button>
        {create.isSuccess && <span role="status">Создано: {create.data.length}</span>}
      </form>
      <ErrorBox error={create.error ?? block.error} />
      <div className="filters">
        <label>
          Показать
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(1);
            }}
          >
            <option value="OPEN">Свободные</option>
            <option value="BOOKED">Занятые</option>
            <option value="BLOCKED">Заблокированные</option>
          </select>
        </label>
      </div>
      {slots.isLoading && <Loading />}
      <ErrorBox error={slots.error} />
      {slots.data && slots.data.items.length === 0 && <Empty>Слотов нет.</Empty>}
      <ul className="grid">
        {slots.data?.items.map((s) => (
          <li key={s.id} className="card slot">
            <div className="time">{fmtDate(s.startsAt)}</div>
            <StatusBadge status={s.status} />
            {s.status === 'OPEN' && (
              <button className="secondary" onClick={() => block.mutate(s.id)}>
                Заблокировать
              </button>
            )}
          </li>
        ))}
      </ul>
      {slots.data && <Pager page={page} totalPages={slots.data.meta.totalPages} onChange={setPage} />}
    </section>
  );
}
