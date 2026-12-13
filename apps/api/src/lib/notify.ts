import type { Prisma } from '@prisma/client';
import { bus } from './events.js';

type Tx = Prisma.TransactionClient;

// Симуляция уведомлений: запись в БД (in-app) + «email» в журнал, доставка в браузер через SSE.
// Публикация в шину выполняется только после успешного commit транзакции (см. flush).
export class NotificationOutbox {
  private pending: { id: string; userId: string; type: string; message: string; createdAt: Date }[] =
    [];

  async add(tx: Tx, userId: string, type: string, message: string) {
    const n = await tx.notification.create({ data: { userId, type, message } });
    this.pending.push(n);
  }

  flush(log?: (msg: string) => void) {
    for (const n of this.pending) {
      log?.(`[email-simulation] to user=${n.userId} type=${n.type}`);
      bus.publish({ ...n, createdAt: n.createdAt.toISOString() });
    }
    this.pending = [];
  }
}
