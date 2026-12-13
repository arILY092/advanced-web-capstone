import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

export async function audit(
  tx: Tx,
  actorId: string | null,
  action: string,
  entity: string,
  entityId?: string,
  meta?: Prisma.InputJsonValue,
) {
  await tx.auditLog.create({ data: { actorId, action, entity, entityId, meta } });
}
