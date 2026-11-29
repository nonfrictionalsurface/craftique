import crypto from "node:crypto";
import { Queue, QueueEvents, Worker, type ConnectionOptions } from "bullmq";
import type { PrismaClient } from "@prisma/client";
import { toPaisa, type PaymentGateway } from "@craftique/shared";
import type { RedisCircuitBreaker } from "../config/redis.js";
import type { EmailSender } from "../lib/adapters.js";
import { stripEmailHeaderInjection } from "../lib/adapters.js";
import type {
  NormalizedWebhookEventType,
  PaymentProvider,
} from "../lib/payments.js";
import { releaseQuoteLock, releaseVariantLocks } from "../lib/redis-locks.js";

/**
 * STRICTLY PII-FREE BullMQ Job Payload (09 §7.2):
 * Contains ONLY IDs, amounts, and operational metadata—ZERO customer names, emails, or addresses.
 */
export interface WebhookJobPayload {
  webhookEventId: string;
  gateway: PaymentGateway;
  normalizedType: NormalizedWebhookEventType;
  gatewaySessionId?: string;
  gatewayTxId?: string;
  amountPaisa?: string;
  currency?: string;
  requestId: string;
}

class OutOfStockRollbackError extends Error {
  constructor(public readonly variantId: string) {
    super(`OUT_OF_STOCK:${variantId}`);
  }
}

export function parseBullMqConnection(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  return {
    host: parsed.hostname,
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 6379,
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    db: parsed.pathname && parsed.pathname.length > 1 ? Number.parseInt(parsed.pathname.slice(1), 10) : 0,
    maxRetriesPerRequest: null,
  };
}

export async function processWebhookPayload(
  deps: {
    prisma: PrismaClient;
    redisBreaker: RedisCircuitBreaker;
    paymentProvider: PaymentProvider;
    emailSender: EmailSender;
  },
  jobData: WebhookJobPayload
): Promise<void> {
  const { prisma, redisBreaker, paymentProvider, emailSender } = deps;

  await prisma.webhookEvent.update({
    where: { id: jobData.webhookEventId },
    data: { attempts: { increment: 1 } },
  });

  if (jobData.normalizedType === "IGNORED") {
    await prisma.webhookEvent.update({
      where: { id: jobData.webhookEventId },
      data: { status: "PROCESSED", processedAt: new Date() },
    });
    return;
  }

  // Locate target Payment by gatewaySessionId or gatewayTxId
  const payment = await prisma.payment.findFirst({
    where: {
      OR: [
        ...(jobData.gatewaySessionId ? [{ gatewaySessionId: jobData.gatewaySessionId }] : []),
        ...(jobData.gatewayTxId ? [{ gatewayTxId: jobData.gatewayTxId }] : []),
      ],
    },
    include: {
      order: { include: { items: true } },
      quote: true,
    },
  });

  if (!payment) {
    await prisma.webhookEvent.update({
      where: { id: jobData.webhookEventId },
      data: { status: "FAILED_DLQ", lastError: "PAYMENT_NOT_FOUND" },
    });
    return;
  }

  // 1. PAYMENT_SUCCEEDED (Exact Amount + INR Currency Check -> Atomic Stock Decrement / Auto-Refund)
  if (jobData.normalizedType === "PAYMENT_SUCCEEDED") {
    const expectedPaisa = toPaisa(payment.amount.toFixed(2));
    if (
      !jobData.amountPaisa ||
      BigInt(jobData.amountPaisa) !== expectedPaisa ||
      jobData.currency !== "INR"
    ) {
      await prisma.webhookEvent.update({
        where: { id: jobData.webhookEventId },
        data: {
          status: "FAILED_DLQ",
          lastError: `AMOUNT_OR_CURRENCY_MISMATCH: expected=${expectedPaisa.toString()} INR, got=${jobData.amountPaisa ?? "null"} ${jobData.currency ?? "null"}`,
        },
      });
      return;
    }

    const txId = jobData.gatewayTxId ?? `tx_${jobData.webhookEventId}`;

    // 1A. Standard Order Payment
    if (payment.order) {
      const order = payment.order;

      // Dispute priority: NEVER flip DISPUTED back to PAID (09 §6)
      if (order.status === "DISPUTED") {
        await prisma.webhookEvent.update({
          where: { id: jobData.webhookEventId },
          data: { status: "PROCESSED", processedAt: new Date(), lastError: "SKIPPED_DISPUTED_PRIORITY" },
        });
        return;
      }

      // Already paid idempotently
      if (order.status === "PAID" || order.status === "SHIPPED" || order.status === "DELIVERED") {
        await prisma.webhookEvent.update({
          where: { id: jobData.webhookEventId },
          data: { status: "PROCESSED", processedAt: new Date() },
        });
        return;
      }

      // Late webhook arriving after 30m sweep cancelled order -> Auto-refund LOCK_EXPIRED
      if (order.status === "CANCELLED") {
        const { gatewayRefundId } = await paymentProvider.createRefund({
          gateway: payment.gateway,
          gatewayTxId: txId,
          amountInr: payment.amount.toFixed(2),
          reason: "LOCK_EXPIRED",
          idempotencyKey: `autorefund_exp_${payment.id}`,
        });
        await prisma.$transaction(async (tx) => {
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "SUCCEEDED", gatewayTxId: txId },
          });
          await tx.refund.create({
            data: {
              paymentId: payment.id,
              gatewayRefundId,
              amount: payment.amount,
              reason: "LOCK_EXPIRED",
              status: "SUCCEEDED",
              initiatedBy: "L3_SYSTEM",
            },
          });
        });
        await prisma.webhookEvent.update({
          where: { id: jobData.webhookEventId },
          data: { status: "PROCESSED", processedAt: new Date() },
        });
        return;
      }

      // Standard PENDING order -> Atomic conditional inventory decrement across ALL items
      try {
        await prisma.$transaction(async (tx) => {
          const sortedItems = [...order.items].sort((a, b) =>
            a.variantId.localeCompare(b.variantId)
          );
          for (const item of sortedItems) {
            const updatedRows = await tx.$executeRaw`
              UPDATE "Variant"
              SET "inventoryCount" = "inventoryCount" - ${item.quantity},
                  "updatedAt" = CURRENT_TIMESTAMP(3)
              WHERE "id" = ${item.variantId}::uuid
                AND "deletedAt" IS NULL
                AND "inventoryCount" >= ${item.quantity}
            `;
            if (updatedRows !== 1) {
              throw new OutOfStockRollbackError(item.variantId);
            }
            const refreshed = await tx.variant.findUniqueOrThrow({
              where: { id: item.variantId },
              select: { inventoryCount: true },
            });
            await tx.inventoryHistory.create({
              data: {
                variantId: item.variantId,
                delta: -item.quantity,
                resultingCount: refreshed.inventoryCount,
                reason: "ORDER_PAID",
                referenceId: order.id,
                actorId: "L3_WEBHOOK_WORKER",
                note: `Order ${order.orderNumber} paid`,
              },
            });
          }

          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "SUCCEEDED", gatewayTxId: txId },
          });
          await tx.order.update({
            where: { id: order.id },
            data: { status: "PAID" },
          });
        });

        // Release Redis locks & clear customer cart (best-effort)
        const variantIds = order.items.map((i) => i.variantId);
        await releaseVariantLocks(redisBreaker, order.customerId, variantIds).catch(() => {});
        await redisBreaker.exec((r) => r.del(`cart:${order.customerId}`)).catch(() => {});

        // Hydrate email fresh from DB at execution time; swallow email outage so Order stays PAID
        try {
          await emailSender.send({
            to: order.customerEmailSnapshot,
            subject: stripEmailHeaderInjection(`Order Confirmed: ${order.orderNumber}`),
            html: `<p>Thank you for your Craftique order <strong>${order.orderNumber}</strong> (Total: INR ${order.totalAmount.toFixed(2)}).</p>`,
            meta: { type: "ORDER_PAID", orderId: order.id },
          });
        } catch {
          // Email retry would be re-queued; never fail paid order webhook
        }
      } catch (err) {
        if (err instanceof OutOfStockRollbackError) {
          // Entire stock tx rolled back -> trigger full automatic refund & mark REFUNDED_OUT_OF_STOCK
          const { gatewayRefundId } = await paymentProvider.createRefund({
            gateway: payment.gateway,
            gatewayTxId: txId,
            amountInr: payment.amount.toFixed(2),
            reason: "OUT_OF_STOCK",
            idempotencyKey: `autorefund_oos_${payment.id}`,
          });
          await prisma.$transaction(async (tx) => {
            await tx.payment.update({
              where: { id: payment.id },
              data: { status: "SUCCEEDED", gatewayTxId: txId },
            });
            await tx.refund.create({
              data: {
                paymentId: payment.id,
                gatewayRefundId,
                amount: payment.amount,
                reason: "OUT_OF_STOCK",
                status: "SUCCEEDED",
                initiatedBy: "L3_SYSTEM",
              },
            });
            await tx.order.update({
              where: { id: order.id },
              data: { status: "REFUNDED_OUT_OF_STOCK" },
            });
          });
          const variantIds = order.items.map((i) => i.variantId);
          await releaseVariantLocks(redisBreaker, order.customerId, variantIds).catch(() => {});
        } else {
          throw err;
        }
      }
    }

    // 1B. Custom Quote Payment (Deposit or Final Balance)
    if (payment.quote) {
      const quote = payment.quote;
      if (quote.status === "DISPUTED") {
        await prisma.webhookEvent.update({
          where: { id: jobData.webhookEventId },
          data: { status: "PROCESSED", processedAt: new Date(), lastError: "SKIPPED_DISPUTED_PRIORITY" },
        });
        return;
      }

      if (payment.paymentType === "QUOTE_DEPOSIT" && quote.status === "ACCEPTED") {
        await prisma.$transaction(async (tx) => {
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "SUCCEEDED", gatewayTxId: txId },
          });
          await tx.quote.update({
            where: { id: quote.id },
            data: { status: "DEPOSIT_PAID" },
          });
        });
        await releaseQuoteLock(redisBreaker, quote.id, "DEPOSIT", quote.requestId).catch(() => {});
      } else if (
        payment.paymentType === "QUOTE_FINAL_BALANCE" &&
        quote.status === "FINAL_PAYMENT_PENDING"
      ) {
        await prisma.$transaction(async (tx) => {
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "SUCCEEDED", gatewayTxId: txId },
          });
          await tx.quote.update({
            where: { id: quote.id },
            data: { status: "COMPLETED" },
          });
          await tx.customRequest.update({
            where: { id: quote.requestId },
            data: { status: "CLOSED" },
          });
        });
        await releaseQuoteLock(redisBreaker, quote.id, "FINAL_BALANCE", quote.requestId).catch(() => {});
      }
    }
  } else if (jobData.normalizedType === "PAYMENT_FAILED") {
    if (payment.status === "INITIATED") {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: "FAILED" },
      });
    }
  } else if (jobData.normalizedType === "DISPUTE_CREATED") {
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "DISPUTED" },
      });
      if (payment.order && payment.order.status !== "DISPUTED") {
        await tx.order.update({
          where: { id: payment.order.id },
          data: {
            preDisputeStatus: payment.order.status,
            status: "DISPUTED",
          },
        });
      }
      if (payment.quote && payment.quote.status !== "DISPUTED") {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: {
            preDisputeStatus: payment.quote.status,
            status: "DISPUTED",
          },
        });
      }
    });
  } else if (jobData.normalizedType === "DISPUTE_WON") {
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "SUCCEEDED" },
      });
      if (payment.order && payment.order.status === "DISPUTED" && payment.order.preDisputeStatus) {
        await tx.order.update({
          where: { id: payment.order.id },
          data: {
            status: payment.order.preDisputeStatus,
            preDisputeStatus: null,
          },
        });
      }
      if (payment.quote && payment.quote.status === "DISPUTED" && payment.quote.preDisputeStatus) {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: {
            status: payment.quote.preDisputeStatus,
            preDisputeStatus: null,
          },
        });
      }
    });
  } else if (jobData.normalizedType === "DISPUTE_LOST") {
    await prisma.$transaction(async (tx) => {
      await tx.refund.create({
        data: {
          paymentId: payment.id,
          gatewayRefundId: `cb_lost_${crypto.randomBytes(8).toString("hex")}`,
          amount: payment.amount,
          reason: "CHARGEBACK_LOST",
          status: "SUCCEEDED",
          initiatedBy: "L3_SYSTEM",
        },
      });
      if (payment.order) {
        await tx.order.update({
          where: { id: payment.order.id },
          data: { status: "REFUNDED", preDisputeStatus: null },
        });
      }
      if (payment.quote) {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: { status: "EXPIRED", preDisputeStatus: null },
        });
      }
    });
  }

  await prisma.webhookEvent.update({
    where: { id: jobData.webhookEventId },
    data: { status: "PROCESSED", processedAt: new Date() },
  });
}

export class WebhookQueueRuntime {
  public readonly queue: Queue<WebhookJobPayload>;
  public readonly worker: Worker<WebhookJobPayload>;
  public readonly events: QueueEvents;
  public readonly enqueuedPayloads: WebhookJobPayload[] = [];

  constructor(deps: {
    redisUrl: string;
    prisma: PrismaClient;
    redisBreaker: RedisCircuitBreaker;
    paymentProvider: PaymentProvider;
    emailSender: EmailSender;
    queueName?: string;
  }) {
    const queueName = deps.queueName ?? "craftique-webhooks";
    const connection = parseBullMqConnection(deps.redisUrl);

    this.queue = new Queue<WebhookJobPayload>(queueName, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 500 },
        removeOnComplete: { age: 24 * 60 * 60 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      },
    });

    this.events = new QueueEvents(queueName, { connection });

    this.worker = new Worker<WebhookJobPayload>(
      queueName,
      async (job) => {
        await processWebhookPayload(
          {
            prisma: deps.prisma,
            redisBreaker: deps.redisBreaker,
            paymentProvider: deps.paymentProvider,
            emailSender: deps.emailSender,
          },
          job.data
        );
      },
      { connection, concurrency: 2 }
    );

    this.queue.on("error", () => {});
    this.events.on("error", () => {});
    this.worker.on("error", () => {});
  }

  async enqueue(payload: WebhookJobPayload) {
    this.enqueuedPayloads.push(payload);
    return this.queue.add(payload.normalizedType, payload, {
      jobId: payload.webhookEventId,
    });
  }

  async waitForEvent(webhookEventId: string, timeoutMs = 8000): Promise<void> {
    const job = await this.queue.getJob(webhookEventId);
    if (!job) return;
    const state = await job.getState();
    if (state === "completed" || state === "failed") return;
    await job.waitUntilFinished(this.events, timeoutMs);
  }

  async close(): Promise<void> {
    await Promise.race([
      Promise.allSettled([
        this.worker.waitUntilReady(),
        this.events.waitUntilReady(),
      ]),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
    await this.worker.close().catch(() => {});
    await this.events.close().catch(() => {});
    await this.queue.close().catch(() => {});
  }
}