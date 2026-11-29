import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import type { EmailSender } from "../../lib/adapters.js";
import { stripEmailHeaderInjection } from "../../lib/adapters.js";
import type { R2StorageAdapter } from "../../lib/r2-client.js";
import { writeAuditLog } from "../../lib/audit.js";

export interface CronRoutesDeps {
  prisma: PrismaClient;
  emailSender: EmailSender;
  r2Client: R2StorageAdapter;
}

/**
 * Private L3A Native Cron Routes (09 §7.1 & 10 §8):
 * Protected by constant-time X-System-API-Key + zero browser Origin in security-core.ts.
 * Uses real PostgreSQL NOW(3) / CURRENT_TIMESTAMP(3) predicates.
 */
export function registerCronRoutes(
  app: FastifyInstance,
  deps: CronRoutesDeps
): void {
  const { prisma, emailSender, r2Client } = deps;

  // 1. POST /v1/system/cron/expire-quotes
  app.post("/v1/system/cron/expire-quotes", async (req, reply) => {
    const expired = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; requestId: string }>>`
        UPDATE "Quote"
        SET "status" = 'EXPIRED', "updatedAt" = CURRENT_TIMESTAMP(3)
        WHERE "status" IN ('QUOTED', 'ACCEPTED')
          AND "expiresAt" <= CURRENT_TIMESTAMP(3)
        RETURNING "id", "requestId"
      `;

      if (rows.length > 0) {
        const reqIds = [...new Set(rows.map((r) => r.requestId))];
        await tx.customRequest.updateMany({
          where: { id: { in: reqIds }, status: "QUOTED" },
          data: { status: "UNDER_REVIEW" },
        });
        await writeAuditLog(tx, {
          actorType: "L3_SYSTEM",
          actorLabel: "cron:expire-quotes",
          action: "CRON_QUOTES_EXPIRED",
          entityType: "Quote",
          entityId: "BATCH",
          changesJson: { count: rows.length, quoteIds: rows.map((r) => r.id) },
          requestId: req.id,
        });
      }
      return rows.length;
    });

    return reply.code(200).send({ data: { expiredCount: expired } });
  });

  // 2. POST /v1/system/cron/abandoned-checkouts
  app.post("/v1/system/cron/abandoned-checkouts", async (req, reply) => {
    // Pass 1: Cancel PENDING orders older than 30 minutes
    const cancelledCount = await prisma.$executeRaw`
      UPDATE "Order"
      SET "status" = 'CANCELLED', "updatedAt" = CURRENT_TIMESTAMP(3)
      WHERE "status" = 'PENDING'
        AND "createdAt" <= CURRENT_TIMESTAMP(3) - INTERVAL '30 minutes'
    `;

    // Pass 2: Send exactly ONE abandoned-checkout reminder on >24h CANCELLED orders
    const toRemind = await prisma.$queryRaw<
      Array<{ id: string; orderNumber: string; customerEmailSnapshot: string }>
    >`
      SELECT "id", "orderNumber", "customerEmailSnapshot"
      FROM "Order"
      WHERE "status" = 'CANCELLED'
        AND "abandonedEmailSentAt" IS NULL
        AND "createdAt" <= CURRENT_TIMESTAMP(3) - INTERVAL '24 hours'
        AND "customerEmailSnapshot" NOT LIKE 'deleted_%@craftique.com'
      LIMIT 50
    `;

    let emailsSent = 0;
    for (const order of toRemind) {
      // Atomic single-send stamp prevents duplicate reminders across concurrent/hourly runs
      const stamped = await prisma.order.updateMany({
        where: { id: order.id, abandonedEmailSentAt: null },
        data: { abandonedEmailSentAt: new Date() },
      });
      if (stamped.count === 1) {
        await emailSender
          .send({
            to: order.customerEmailSnapshot,
            subject: stripEmailHeaderInjection(`Complete your Craftique order ${order.orderNumber}`),
            html: `<p>Your handcrafted selection (${order.orderNumber}) is still waiting if available.</p>`,
            meta: { type: "ABANDONED_CHECKOUT", orderId: order.id },
          })
          .catch(() => {});
        emailsSent += 1;
      }
    }

    if (cancelledCount > 0 || emailsSent > 0) {
      await writeAuditLog(prisma, {
        actorType: "L3_SYSTEM",
        actorLabel: "cron:abandoned-checkouts",
        action: "CRON_ABANDONED_SWEEP",
        entityType: "Order",
        entityId: "BATCH",
        changesJson: { cancelledCount, emailsSent },
        requestId: req.id,
      });
    }

    return reply.code(200).send({ data: { cancelledCount, emailsSent } });
  });

  // 3. POST /v1/system/cron/anonymize-customers (DPDP Act & DPDP Rules 2025 WF-PRV-02)
  app.post("/v1/system/cron/anonymize-customers", async (req, reply) => {
    const candidates = await prisma.customer.findMany({
      where: {
        deletedAt: { not: null },
        NOT: { email: { startsWith: "deleted_" } },
      },
      select: { id: true },
      take: 100,
    });

    let anonymizedCount = 0;
    for (const cus of candidates) {
      const anonymizedEmail = `deleted_${cus.id}@craftique.com`;
      await prisma.$transaction(async (tx) => {
        await tx.customer.update({
          where: { id: cus.id },
          data: {
            email: anonymizedEmail,
            name: "Deleted User",
            googleSub: null,
          },
        });
        await tx.customerAddress.deleteMany({ where: { customerId: cus.id } });
        await tx.customerRefreshToken.deleteMany({ where: { customerId: cus.id } });

        // Scrub PII snapshots ONLY on unpaid CANCELLED orders; PAID/SHIPPED/REFUNDED stay intact for 8-year tax ledger
        await tx.order.updateMany({
          where: { customerId: cus.id, status: "CANCELLED" },
          data: {
            customerEmailSnapshot: anonymizedEmail,
            shippingAddressJson: { redacted: true },
          },
        });
      });
      anonymizedCount += 1;
    }

    if (anonymizedCount > 0) {
      await writeAuditLog(prisma, {
        actorType: "L3_SYSTEM",
        actorLabel: "cron:anonymize-customers",
        action: "CRON_DPDP_ANONYMIZED",
        entityType: "Customer",
        entityId: "BATCH",
        changesJson: { anonymizedCount },
        requestId: req.id,
      });
    }

    return reply.code(200).send({ data: { anonymizedCount } });
  });

  // 4. POST /v1/system/cron/cleanup-r2 (Deletes >24h unreferenced keys; keeps active + soft-deleted DB keys)
  app.post("/v1/system/cron/cleanup-r2", async (req, reply) => {
    // Query ALL rows (including soft-deleted!) so historical/soft-deleted keys are NEVER purged
    const [products, portfolio, popups] = await Promise.all([
      prisma.product.findMany({ select: { imageKeys: true } }),
      prisma.portfolioItem.findMany({ select: { imageKey: true } }),
      prisma.popupCampaign.findMany({ select: { imageKey: true } }),
    ]);

    const referenced = new Set<string>();
    for (const p of products) {
      for (const k of p.imageKeys) referenced.add(k);
    }
    for (const item of portfolio) {
      if (item.imageKey) referenced.add(item.imageKey);
    }
    for (const pop of popups) {
      if (pop.imageKey) referenced.add(pop.imageKey);
    }

    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const allObjects = await r2Client.listObjects();
    let deletedCount = 0;

    for (const obj of allObjects) {
      if (!referenced.has(obj.key) && obj.lastModified.getTime() < cutoffMs) {
        await r2Client.deleteObject(obj.key);
        deletedCount += 1;
      }
    }

    if (deletedCount > 0) {
      await writeAuditLog(prisma, {
        actorType: "L3_SYSTEM",
        actorLabel: "cron:cleanup-r2",
        action: "CRON_R2_ORPHANS_PURGED",
        entityType: "Media",
        entityId: "R2_BUCKET",
        changesJson: { deletedCount },
        requestId: req.id,
      });
    }

    return reply.code(200).send({ data: { deletedCount } });
  });
}