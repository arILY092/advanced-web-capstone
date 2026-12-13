import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, type Notification } from '../api/client';
import { Empty, ErrorBox, Loading } from '../components/ui';

export function NotificationsPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ items: Notification[]; unreadCount: number }>('/notifications'),
  });
  const read = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  return (
    <section>
      <h1>Уведомления</h1>
      <p className="muted">Новые уведомления приходят в реальном времени (SSE) без перезагрузки страницы.</p>
      {q.isLoading && <Loading />}
      <ErrorBox error={q.error} />
      {q.data && q.data.items.length === 0 && <Empty>Уведомлений нет.</Empty>}
      <ul className="list">
        {q.data?.items.map((n) => (
          <li key={n.id} className={n.readAt ? 'read' : 'unread'}>
            <span className="muted">{fmtDate(n.createdAt)}</span> {n.message}
            {!n.readAt && (
              <button className="link" onClick={() => read.mutate(n.id)}>
                Прочитано
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
