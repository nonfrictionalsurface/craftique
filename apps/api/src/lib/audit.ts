import type { Prisma, PrismaClient } from "@prisma/client";
import type { ActorType } from "@craftique/shared";

type PrismaLike = PrismaClient | Prisma.TransactionClient;

export async function writeAuditLog(
  db: PrismaLike,
  params: {
    adminId?: string | null;
    actorType: ActorType;
    actorLabel: string;
    action: string;
    entityType: string;
    entityId: string;
    changesJson: Prisma.InputJsonValue;
    ipAddress?: string | null;
    requestId?: string | null;
  }
): Promise<void> {
  await db.auditLog.create({
    data: {
      adminId: params.adminId ?? null,
      actorType: params.actorType,
      actorLabel: params.actorLabel,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      changesJson: params.changesJson,
      ipAddress: params.ipAddress ?? null,
      requestId: params.requestId ?? null,
    },
  });
}