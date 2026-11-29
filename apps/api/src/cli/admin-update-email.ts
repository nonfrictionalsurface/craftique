import type { PrismaClient } from "@prisma/client";
import type { Redis } from "ioredis";
import { writeAuditLog } from "../lib/audit.js";

export async function runAdminUpdateEmail(
  deps: { prisma: PrismaClient; redis: Redis },
  currentEmailInput: string,
  newEmailInput: string
): Promise<{ adminId: string; newEmail: string; sessionsRevoked: number }> {
  const currentEmail = currentEmailInput.trim().toLowerCase();
  const newEmail = newEmailInput.trim().toLowerCase();
  const admin = await deps.prisma.admin.findUnique({ where: { email: currentEmail } });
  if (!admin) {
    throw new Error(`Admin not found for email: ${currentEmail}`);
  }

  await deps.prisma.$transaction(async (tx) => {
    await tx.admin.update({
      where: { id: admin.id },
      data: { email: newEmail },
    });
    await writeAuditLog(tx, {
      adminId: admin.id,
      actorType: "CLI_OPERATOR",
      actorLabel: "railway-cli:admin-update-email",
      action: "CLI_ADMIN_EMAIL_UPDATED",
      entityType: "Admin",
      entityId: admin.id,
      changesJson: { from: currentEmail, to: newEmail },
    });
  });

  const sessionKeys = await deps.redis.keys("admin:sess:*");
  if (sessionKeys.length > 0) {
    await deps.redis.del(...sessionKeys);
  }
  return { adminId: admin.id, newEmail, sessionsRevoked: sessionKeys.length };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  const { getEnv } = await import("../config/env.js");
  const { createPrismaClient } = await import("../config/prisma.js");
  const { createRedisClient } = await import("../config/redis.js");
  const [oldEmail, newEmail] = [process.argv[2], process.argv[3]];
  if (!oldEmail || !newEmail) {
    console.error("Usage: tsx src/cli/admin-update-email.ts <old-email> <new-email>");
    process.exit(1);
  }
  const env = getEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  try {
    const res = await runAdminUpdateEmail({ prisma, redis }, oldEmail, newEmail);
    console.log("CLI ADMIN EMAIL UPDATE COMPLETE:", res);
  } finally {
    await prisma.$disconnect();
    await redis.quit();
  }
}