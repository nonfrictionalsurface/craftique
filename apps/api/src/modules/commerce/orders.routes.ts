import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  AdminOrderStatusUpdateSchema,
  ManualRefundSchema,
  OrderLookupSchema,
  toPaisa,
} from "@craftique/shared";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import { safeEqual, sha256Hex } from "../../lib/crypto.js";
import { writeAuditLog } from "../../lib/audit.js";
import {
  assertEtagMatches,
  requireIfMatchDate,
  setEtagHeader,
} from "../../lib/optimistic-lock.js";
import type { PaymentProvider } from "../../lib/payments.js";
import type { createAuthGuards } from "../../plugins/auth-context.js";
import { createIdempotencyPreHandler } from "../../plugins/idempotency.js";

const DUMMY_SHA256 = "0".repeat(64);

export interface OrderRoutesDeps {
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  authGuards: ReturnType<typeof createAuthGuards>;
  paymentProvider: PaymentProvider;
}

export function registerOrderRoutes(app: FastifyInstance, deps: OrderRoutesDeps): void {
  const { prisma, redisBreaker, authGuards, paymentProvider } = deps;

  // ==========================================================================
  // 1. GUEST ORDER LOOKUP (Body-only token + dummy-hash anti-enumeration + zero PII leak)
  // ==========================================================================
  app.post("/v1/orders/lookup", async (req, reply) => {
    const body = OrderLookupSchema.parse(req.body);
    const providedHash = sha256Hex(body.accessToken);

    const order = await prisma.order.findUnique({
      where: { orderNumber: body.orderNumber },
      include: {
        guestAccessToken: true,
        items: {
          select: {
            productTitleSnapshot: true,
            variantLabelSnapshot: true,
            quantity: true,
            unitPriceSnapshot: true,
          },
        },
      },
    });

    const storedHash = order?.guestAccessToken?.tokenHash ?? DUMMY_SHA256;
    const hashMatches = safeEqual(providedHash, storedHash);
    const notExpired =
      Boolean(order?.guestAccessToken) &&
      order!.guestAccessToken!.expiresAt > new Date();

    if (!order || !hashMatches || !notExpired) {
      throw new AppError(404, "NOT_FOUND", "Order not found.");
    }

    // Safe tracking projection only — omits full street address, phone, email & gateway IDs
    return reply.code(200).send({
      data: {
        orderNumber: order.orderNumber,
        status: order.status,
        totalAmount: order.totalAmount.toFixed(2),
        trackingNumber: order.trackingNumber,
        carrierName: order.carrierName,
        createdAt: order.createdAt,
        items: order.items,
      },
    });
  });

  // ==========================================================================
  // 2. CUSTOMER ORDER VIEWS & ATOMIC PRE-SHIPMENT SELF-CANCEL
  // ==========================================================================
  app.get(
    "/v1/orders",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const orders = await prisma.order.findMany({
        where: { customerId: req.customerAuth!.sub },
        include: { items: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      return reply.code(200).send({ data: orders });
    }
  );

  app.get(
    "/v1/orders/:id",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const order = await prisma.order.findFirst({
        where: { id, customerId: req.customerAuth!.sub },
        include: { items: true, payments: { include: { refunds: true } } },
      });
      // Strict IDOR protection: return 404 NOT_FOUND for another customer's order
      if (!order) {
        throw new AppError(404, "NOT_FOUND", "Order not found.");
      }
      return reply.code(200).send({ data: order });
    }
  );

  app.post(
    "/v1/orders/:id/cancel",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const customerId = req.customerAuth!.sub;

      // Atomic conditional transition prevents race with Admin SHIPPED (10 §5)
      const cancelled = await prisma.$transaction(async (tx) => {
        const existing = await tx.order.findFirst({
          where: { id, customerId },
          include: {
            items: true,
            payments: { where: { status: "SUCCEEDED" }, take: 1 },
          },
        });
        if (!existing) {
          throw new AppError(404, "NOT_FOUND", "Order not found.");
        }

        const flipped = await tx.order.updateMany({
          where: { id, customerId, status: "PAID" },
          data: { status: "REFUNDED" },
        });
        if (flipped.count !== 1) {
          throw new AppError(
            409,
            "INVALID_STATE_TRANSITION",
            "Order can only be cancelled while in PAID pre-shipment state."
          );
        }

        // Restore variant inventory + append-only InventoryHistory
        for (const item of existing.items) {
          const updatedVar = await tx.variant.update({
            where: { id: item.variantId },
            data: { inventoryCount: { increment: item.quantity } },
            select: { inventoryCount: true },
          });
          await tx.inventoryHistory.create({
            data: {
              variantId: item.variantId,
              delta: item.quantity,
              resultingCount: updatedVar.inventoryCount,
              reason: "REFUND_RESTORE",
              referenceId: existing.id,
              actorId: customerId,
              note: `Customer pre-shipment cancellation of ${existing.orderNumber}`,
            },
          });
        }

        const paidPayment = existing.payments[0];
        if (!paidPayment || !paidPayment.gatewayTxId) {
          throw new AppError(409, "CONFLICT", "No settled payment found for order refund.");
        }

        const pendingRefund = await tx.refund.create({
          data: {
            paymentId: paidPayment.id,
            gatewayRefundId: `pending_${crypto.randomUUID()}`,
            amount: paidPayment.amount,
            reason: "CUSTOMER_CANCELLED",
            status: "PENDING",
            initiatedBy: "L3_SYSTEM",
          },
        });

        return {
          orderNumber: existing.orderNumber,
          payment: paidPayment,
          refundId: pendingRefund.id,
        };
      });

      // Execute gateway refund after DB lock/state transition succeeded
      const { gatewayRefundId } = await paymentProvider.createRefund({
        gateway: cancelled.payment.gateway,
        gatewayTxId: cancelled.payment.gatewayTxId!,
        amountInr: cancelled.payment.amount.toFixed(2),
        reason: "CUSTOMER_CANCELLED",
        idempotencyKey: `cancel_refund_${cancelled.refundId}`,
      });

      await prisma.refund.update({
        where: { id: cancelled.refundId },
        data: { gatewayRefundId, status: "SUCCEEDED" },
      });

      return reply.code(200).send({
        data: {
          orderId: id,
          status: "REFUNDED",
          gatewayRefundId,
        },
      });
    }
  );

  // ==========================================================================
  // 3. ADMIN ORDER MANAGEMENT & UNIFIED MANUAL REFUND (trg_prevent_over_refund)
  // ==========================================================================
  app.get(
    "/v1/admin/orders",
    { preHandler: [authGuards.requireAdmin] },
    async (_req, reply) => {
      const orders = await prisma.order.findMany({
        include: { items: true, payments: { include: { refunds: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      return reply.code(200).send({ data: orders });
    }
  );

  app.get(
    "/v1/admin/orders/:id",
    { preHandler: [authGuards.requireAdmin] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const order = await prisma.order.findUnique({
        where: { id },
        include: { items: true, payments: { include: { refunds: true } } },
      });
      if (!order) throw new AppError(404, "NOT_FOUND", "Order not found.");
      setEtagHeader(reply, order.updatedAt);
      return reply.code(200).send({ data: order });
    }
  );

  app.put(
    "/v1/admin/orders/:id/status",
    { preHandler: [authGuards.requireAdmin] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const expectedAt = requireIfMatchDate(req);
      const body = AdminOrderStatusUpdateSchema.parse(req.body);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.order.findUnique({ where: { id } });
        if (!existing) throw new AppError(404, "NOT_FOUND", "Order not found.");
        assertEtagMatches(expectedAt, existing.updatedAt);

        if (existing.status === "DISPUTED" && !body.disputeOverride) {
          throw new AppError(
            409,
            "INVALID_STATE_TRANSITION",
            "Order is DISPUTED; explicit disputeOverride is required."
          );
        }

        if (body.status === "SHIPPED") {
          if (!body.trackingNumber || !body.carrierName) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "trackingNumber and carrierName are required to mark an order SHIPPED."
            );
          }
          // Atomic status + ETag check serializes cleanly against L1 /orders/:id/cancel
          const res = await tx.order.updateMany({
            where: { id, updatedAt: existing.updatedAt, status: "PAID" },
            data: {
              status: "SHIPPED",
              trackingNumber: body.trackingNumber,
              carrierName: body.carrierName,
            },
          });
          if (res.count !== 1) {
            throw new AppError(
              409,
              "INVALID_STATE_TRANSITION",
              "Order is no longer in PAID state (cancelled or modified concurrently)."
            );
          }
        } else if (body.status === "DELIVERED") {
          const res = await tx.order.updateMany({
            where: { id, updatedAt: existing.updatedAt, status: "SHIPPED" },
            data: { status: "DELIVERED" },
          });
          if (res.count !== 1) {
            throw new AppError(
              409,
              "INVALID_STATE_TRANSITION",
              "Only SHIPPED orders can transition to DELIVERED."
            );
          }
        } else {
          throw new AppError(
            409,
            "INVALID_STATE_TRANSITION",
            `Unsupported manual status transition to ${body.status}.`
          );
        }

        const row = await tx.order.findUniqueOrThrow({ where: { id } });
        await writeAuditLog(tx, {
          adminId: req.adminAuth!.sub,
          actorType: "L2_ADMIN",
          actorLabel: req.adminAuth!.sub,
          action: "ORDER_STATUS_UPDATED",
          entityType: "Order",
          entityId: id,
          changesJson: { from: existing.status, to: row.status, trackingNumber: row.trackingNumber },
          ipAddress: req.clientIp,
          requestId: req.id,
        });
        return row;
      });

      setEtagHeader(reply, updated.updatedAt);
      return reply.code(200).send({ data: updated });
    }
  );

  // Unified Admin Manual Refund (Order or Quote Payment) backed by PG trg_prevent_over_refund
  app.post(
    "/v1/admin/payments/:paymentId/refund",
    {
      preHandler: [
        authGuards.requireAdmin,
        createIdempotencyPreHandler(redisBreaker, "admin_manual_refund"),
      ],
    },
    async (req, reply) => {
      const { paymentId } = z.object({ paymentId: z.string().uuid() }).strict().parse(req.params);
      const body = ManualRefundSchema.parse(req.body);

      const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: { order: true },
      });
      if (!payment) {
        throw new AppError(404, "NOT_FOUND", "Payment not found.");
      }
      if (payment.status !== "SUCCEEDED" || !payment.gatewayTxId) {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          "Only SUCCEEDED payments can be refunded."
        );
      }

      // Reserve Refund row in PostgreSQL FIRST so trg_prevent_over_refund (SELECT FOR UPDATE)
      // atomically blocks parallel over-refunds BEFORE any gateway API call is issued.
      let pendingRefund;
      try {
        pendingRefund = await prisma.refund.create({
          data: {
            paymentId,
            gatewayRefundId: `pending_${crypto.randomUUID()}`,
            amount: body.amount,
            reason: body.reason,
            status: "PENDING",
            initiatedBy: "L2_ADMIN",
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (msg.includes("Cumulative refunds")) {
          throw new AppError(
            409,
            "CONFLICT",
            "Cumulative refund amount exceeds the original payment amount."
          );
        }
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2010") {
          throw new AppError(409, "CONFLICT", "Refund rejected by database financial invariant.");
        }
        throw err;
      }

      try {
        const { gatewayRefundId } = await paymentProvider.createRefund({
          gateway: payment.gateway,
          gatewayTxId: payment.gatewayTxId,
          amountInr: body.amount,
          reason: body.reason,
          idempotencyKey: `manual_refund_${pendingRefund.id}`,
        });

        const settled = await prisma.$transaction(async (tx) => {
          const ref = await tx.refund.update({
            where: { id: pendingRefund.id },
            data: { gatewayRefundId, status: "SUCCEEDED" },
          });

          // If cumulative succeeded refunds equal full Payment.amount, mark Order REFUNDED
          if (payment.orderId) {
            const allRefs = await tx.refund.findMany({
              where: { paymentId, status: "SUCCEEDED" },
              select: { amount: true },
            });
            const totalRefPaisa = allRefs.reduce(
              (sum, r) => sum + toPaisa(r.amount.toFixed(2)),
              0n
            );
            if (totalRefPaisa === toPaisa(payment.amount.toFixed(2))) {
              await tx.order.update({
                where: { id: payment.orderId },
                data: { status: "REFUNDED" },
              });
            }
          }

          await writeAuditLog(tx, {
            adminId: req.adminAuth!.sub,
            actorType: "L2_ADMIN",
            actorLabel: req.adminAuth!.sub,
            action: "MANUAL_REFUND_ISSUED",
            entityType: "Payment",
            entityId: paymentId,
            changesJson: { refundId: ref.id, amount: body.amount, reason: body.reason },
            ipAddress: req.clientIp,
            requestId: req.id,
          });
          return ref;
        });

        return reply.code(201).send({ data: settled });
      } catch (err) {
        await prisma.refund.update({
          where: { id: pendingRefund.id },
          data: { status: "FAILED" },
        });
        throw err;
      }
    }
  );
}