import { EventEmitter } from 'node:events';

// Внутрипроцессная шина событий для SSE. При горизонтальном масштабировании
// заменяется на Redis Pub/Sub или PostgreSQL LISTEN/NOTIFY (см. ограничения в README).
export interface NotificationEvent {
  id: string;
  userId: string;
  type: string;
  message: string;
  createdAt: string;
}

class NotificationBus extends EventEmitter {
  publish(evt: NotificationEvent) {
    this.emit(`user:${evt.userId}`, evt);
  }
}

export const bus = new NotificationBus();
bus.setMaxListeners(1000);
