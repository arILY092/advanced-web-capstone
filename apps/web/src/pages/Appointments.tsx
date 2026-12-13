import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, qs, type Appointment, type Page } from '../api/client';
import { useAuth } from '../auth';
import { Empty, ErrorBox, Loading, Pager, StatusBadge } from '../components/ui';

export function AppointmentsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['appointments', status, page],
    queryFn: () => api<Page<Appointment>>(`/appointments?${qs({ status, page, pageSize: 10 })}`),
    placeholderData: keepPreviousData,
  });
  const action = useMutation({
    mutationFn: ({ id, op }: { id: string; op: 'cancel' | 'complete' }) =>
      api(`/appointments/${id}/${op}`, { method: 'PATCH' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      void qc.invalidateQueries({ queryKey: ['slots'] });
    },
  });

  return (
    <section>
      <h1>{user?.role === 'PATIENT' ? 'Мои записи' : 'Записи пациентов'}</h1>
      <div className="filters">
        <label>
          Статус
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все</option>
            <option value="BOOKED">Записан</option>
            <option value="COMPLETED">Завершена</option>
            <option value="CANCELLED">Отменена</option>
          </select>
        </label>
      </div>
      <ErrorBox error={action.error} />
      {list.isLoading && <Loading />}
      <ErrorBox error={list.error} />
      {list.data && list.data.items.length === 0 && <Empty>Записей пока нет.</Empty>}
      {list.data && list.data.items.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Дата и время</th>
                <th>{user?.role === 'PATIENT' ? 'Врач' : 'Пациент'}</th>
                <th>Специальность</th>
                <th>Причина</th>
                <th>Статус</th>
                <th>Действия</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((a) => (
                <tr key={a.id}>
                  <td>{fmtDate(a.slot.startsAt)}</td>
                  <td>{user?.role === 'PATIENT' ? a.slot.doctor.fullName : a.patient.fullName}</td>
                  <td>{a.slot.doctor.specialty}</td>
                  <td>{a.reason}</td>
                  <td>
                    <StatusBadge status={a.status} />
                  </td>
                  <td className="row">
                    {a.status === 'BOOKED' && (
                      <button
                        className="secondary"
                        disabled={action.isPending}
                        onClick={() => action.mutate({ id: a.id, op: 'cancel' })}
                      >
                        Отменить
                      </button>
                    )}
                    {a.status === 'BOOKED' && user?.role !== 'PATIENT' && (
                      <button disabled={action.isPending} onClick={() => action.mutate({ id: a.id, op: 'complete' })}>
                        Завершить
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pager page={page} totalPages={list.data.meta.totalPages} onChange={setPage} />}
    </section>
  );
}
