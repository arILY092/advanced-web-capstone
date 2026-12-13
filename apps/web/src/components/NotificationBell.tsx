import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Notification } from '../api/client';

// Подписка на SSE. EventSource переподключается сам (retry задаёт сервер);
// после каждого (пере)подключения список уведомлений перечитывается, чтобы не потерять события.
export function NotificationBell() {
  const qc = useQueryClient();
  const [toast, setToast] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ items: Notification[]; unreadCount: number }>('/notifications'),
  });

  useEffect(() => {
    const es = new EventSource('/api/notifications/stream');
    es.addEventListener('ready', () => {
      setOnline(true);
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    });
    es.addEventListener('notification', (e) => {
      const n = JSON.parse((e as MessageEvent).data) as Notification;
      setToast(n.message);
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      setTimeout(() => setToast(null), 5000);
    });
    es.onerror = () => setOnline(false);
    return () => es.close();
  }, [qc]);

  const unread = q.data?.unreadCount ?? 0;
  return (
    <>
      <Link
        to="/notifications"
        className="bell"
        aria-label={`Уведомления: непрочитанных ${unread}`}
        title={online ? 'Онлайн' : 'Переподключение…'}
      >
        🔔
        {unread > 0 && (
          <span className="count" data-testid="unread-count">
            {unread}
          </span>
        )}
        <span className={`dot ${online ? 'on' : 'off'}`} />
      </Link>
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}
