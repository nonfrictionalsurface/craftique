import type { PrismaClient } from "@prisma/client";
import type { Redis } from "ioredis";
import { writeAuditLog } from "../lib/audit.js";

export async function runAdminRecover(
  deps: { prisma: PrismaClient; redis: Redis },
  emailInput: string
): Promise<{ adminId: string; sessionsRevoked: number }> {
  const email = emailInput.trim().toLowerCase();
  const admin = await deps.prisma.admin.findUnique({ where: { email } });
  if (!admin) {
    throw new Error(`Admin not found for email: ${email}`);
  }

  await deps.prisma.$transaction(async (tx) => {
    await tx.admin.update({
      where: { id: admin.id },
      data: { totpEnabled: false, totpSecretEncrypted: null },
    });
    await tx.adminBackupCode.deleteMany({ where: { adminId: admin.id } });
    await writeAuditLog(tx, {
      adminId: admin.id,
      actorType: "CLI_OPERATOR",
      actorLabel: "railway-cli:admin-recover",
      action: "CLI_ADMIN_2FA_RESET",
      entityType: "Admin",
      entityId: admin.id,
      changesJson: { totpEnabled: false },
    });
  });

  const sessionKeys = await deps.redis.keys("admin:sess:*");
  if (sessionKeys.length > 0) {
    await deps.redis.del(...sessionKeys);
  }
  return { adminId: admin.id, sessionsRevoked: sessionKeys.length };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  const { getEnv } = await import("../config/env.js");
  const { createPrismaClient } = await import("../config/prisma.js");
  const { createRedisClient } = await import("../config/redis.js");
  const email = process.argv[2];
  if (!email) {
    console.error("Usage: tsx src/cli/admin-recover.ts <admin-email>");
    process.exit(1);
  }
  const env = getEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  try {
    const res = await runAdminRecover({ prisma, redis }, email);
    console.log("CLI ADMIN RECOVER COMPLETE:", res);
  } finally {
    await prisma.$disconnect();
    await redis.quit();
  }
}