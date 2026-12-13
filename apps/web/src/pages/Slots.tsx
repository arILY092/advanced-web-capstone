import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, qs, type Doctor, type Page, type Slot } from '../api/client';
import { Empty, ErrorBox, Loading, Pager } from '../components/ui';

export function SlotsPage() {
  const qc = useQueryClient();
  const [specialty, setSpecialty] = useState('');
  const [date, setDate] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const doctors = useQuery({ queryKey: ['doctors'], queryFn: () => api<Doctor[]>('/doctors'), staleTime: 300_000 });
  const specialties = [...new Set(doctors.data?.map((d) => d.specialty) ?? [])];

  const from = date ? new Date(`${date}T00:00:00`).toISOString() : undefined;
  const to = date ? new Date(`${date}T23:59:59`).toISOString() : undefined;
  const slots = useQuery({
    queryKey: ['slots', specialty, date, page],
    queryFn: () => api<Page<Slot>>(`/slots?${qs({ specialty, from, to, page, pageSize: 12 })}`),
    placeholderData: keepPreviousData,
  });

  const book = useMutation({
    mutationFn: (v: { slotId: string; reason: string }) =>
      api('/appointments', { method: 'POST', body: JSON.stringify(v) }),
    onSuccess: () => {
      setDone(`Вы записаны на ${fmtDate(selected!.startsAt)} к врачу ${selected!.doctor.fullName}`);
      setSelected(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['slots'] });
      void qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    // При конфликте (слот занят другим пациентом) обновляем список, чтобы показать актуальные данные.
    onError: () => void qc.invalidateQueries({ queryKey: ['slots'] }),
  });

  return (
    <section>
      <h1>Запись на приём</h1>
      <div className="filters" role="search">
        <label>
          Специальность
          <select
            value={specialty}
            onChange={(e) => {
              setSpecialty(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все</option>
            {specialties.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Дата
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      {done && (
        <div className="alert success" role="status">
          {done}
        </div>
      )}
      {slots.isLoading && <Loading />}
      <ErrorBox error={slots.error} />
      {slots.data && slots.data.items.length === 0 && <Empty>Свободных слотов по заданным условиям нет.</Empty>}
      <ul className="grid">
        {slots.data?.items.map((s) => (
          <li key={s.id} className="card slot">
            <div className="time">{fmtDate(s.startsAt)}</div>
            <div>{s.doctor.fullName}</div>
            <div className="muted">
              {s.doctor.specialty} · каб. {s.doctor.room}
            </div>
            <button
              onClick={() => {
                setSelected(s);
                setDone(null);
                book.reset();
              }}
              aria-label={`Выбрать ${fmtDate(s.startsAt)} ${s.doctor.fullName}`}
            >
              Выбрать
            </button>
          </li>
        ))}
      </ul>
      {slots.data && <Pager page={page} totalPages={slots.data.meta.totalPages} onChange={setPage} />}

      {selected && (
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="book-title">
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              book.mutate({ slotId: selected.id, reason });
            }}
          >
            <h2 id="book-title">Подтверждение записи</h2>
            <p>
              {fmtDate(selected.startsAt)} — {selected.doctor.fullName} ({selected.doctor.specialty})
            </p>
            <label>
              Причина обращения
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                minLength={3}
                maxLength={500}
                autoFocus
              />
            </label>
            <ErrorBox error={book.error} />
            <div className="row">
              <button type="submit" disabled={book.isPending}>
                {book.isPending ? 'Записываем…' : 'Записаться'}
              </button>
              <button type="button" className="secondary" onClick={() => setSelected(null)}>
                Отмена
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
