import { useState, type FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, qs, type Page, type User } from '../api/client';
import { useAuth } from '../auth';
import { Empty, ErrorBox, Loading, Pager } from '../components/ui';

const label: Record<string, string> = {
  BOOKED: 'активные',
  COMPLETED: 'завершённые',
  CANCELLED: 'отменённые',
  PATIENT: 'Пациенты',
  DOCTOR: 'Врачи',
  ADMIN: 'Администраторы',
};

interface Audit {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorEmail: string | null;
  createdAt: string;
}
interface Stats {
  appointmentsByStatus: Record<string, number>;
  users: Record<string, number>;
  bySpecialty: { specialty: string; booked: number; open: number }[];
}

export default function AdminPage() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const stats = useQuery({ queryKey: ['stats'], queryFn: () => api<Stats>('/admin/stats') });
  const users = useQuery({
    queryKey: ['users', q, page],
    queryFn: () => api<Page<User>>(`/admin/users?${qs({ q, page, pageSize: 10 })}`),
    placeholderData: keepPreviousData,
  });
  const audit = useQuery({
    queryKey: ['audit', auditPage],
    queryFn: () => api<Page<Audit>>(`/admin/audit-logs?${qs({ page: auditPage, pageSize: 10 })}`),
    placeholderData: keepPreviousData,
  });
  const toggle = useMutation({
    mutationFn: (u: User) =>
      api(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !u.isActive }) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
  const [doc, setDoc] = useState({ email: '', password: '', fullName: '', specialty: '', room: '' });
  const createDoc = useMutation({
    mutationFn: () => api('/admin/doctors', { method: 'POST', body: JSON.stringify(doc) }),
    onSuccess: () => {
      setDoc({ email: '', password: '', fullName: '', specialty: '', room: '' });
      void qc.invalidateQueries();
    },
  });

  return (
    <section>
      <h1>Администрирование</h1>
      <h2>Статистика</h2>
      {stats.isLoading && <Loading />}
      <ErrorBox error={stats.error} />
      {stats.data && (
        <div className="grid">
          {Object.entries(stats.data.appointmentsByStatus).map(([k, v]) => (
            <div key={k} className="card kpi">
              <span className="muted">Записи: {label[k] ?? k}</span>
              <strong>{v}</strong>
            </div>
          ))}
          {Object.entries(stats.data.users).map(([k, v]) => (
            <div key={k} className="card kpi">
              <span className="muted">{label[k] ?? k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      )}
      <h2>Пользователи</h2>
      <input
        placeholder="Поиск по email или ФИО"
        aria-label="Поиск пользователей"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
      />
      <ErrorBox error={users.error ?? toggle.error} />
      {users.data && users.data.items.length === 0 && <Empty>Никого не найдено.</Empty>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ФИО</th>
              <th>Email</th>
              <th>Роль</th>
              <th>Статус</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.data?.items.map((u) => (
              <tr key={u.id}>
                <td>{u.fullName}</td>
                <td>{u.email}</td>
                <td>{u.role}</td>
                <td>{u.isActive ? 'Активен' : 'Заблокирован'}</td>
                <td>
                  {u.id !== me?.id && (
                    <button className="secondary" onClick={() => toggle.mutate(u)}>
                      {u.isActive ? 'Заблокировать' : 'Разблокировать'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {users.data && <Pager page={page} totalPages={users.data.meta.totalPages} onChange={setPage} />}

      <h2>Новый врач</h2>
      <form
        className="card filters"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          createDoc.mutate();
        }}
      >
        {(['fullName', 'email', 'password', 'specialty', 'room'] as const).map((f) => (
          <label key={f}>
            {{ fullName: 'ФИО', email: 'Email', password: 'Пароль', specialty: 'Специальность', room: 'Кабинет' }[f]}
            <input
              type={f === 'password' ? 'password' : f === 'email' ? 'email' : 'text'}
              value={doc[f]}
              onChange={(e) => setDoc({ ...doc, [f]: e.target.value })}
              required
            />
          </label>
        ))}
        <button type="submit" disabled={createDoc.isPending}>
          Создать
        </button>
        {createDoc.isSuccess && <span role="status">Врач создан</span>}
      </form>
      <ErrorBox error={createDoc.error} />

      <h2>Журнал аудита</h2>
      {audit.isLoading && <Loading />}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Время</th>
              <th>Действие</th>
              <th>Объект</th>
              <th>Кто</th>
            </tr>
          </thead>
          <tbody>
            {audit.data?.items.map((a) => (
              <tr key={a.id}>
                <td>{fmtDate(a.createdAt)}</td>
                <td>
                  <code>{a.action}</code>
                </td>
                <td>{a.entity}</td>
                <td>{a.actorEmail ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {audit.data && <Pager page={auditPage} totalPages={audit.data.meta.totalPages} onChange={setAuditPage} />}
    </section>
  );
}
