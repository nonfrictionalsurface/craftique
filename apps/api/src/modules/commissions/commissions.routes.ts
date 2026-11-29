import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  AdminQuoteStatusUpdateSchema,
  computeQuoteFinancials,
  CustomRequestSchema,
  CustomRequestUpdateSchema,
  QuoteAcceptSchema,
  QuoteCreateSchema,
  QuoteRequestRevisionSchema,
  QuoteReviseSchema,
} from "@craftique/shared";
import type { AppEnv } from "../../config/env.js";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import {
  escapeHtml,
  stripEmailHeaderInjection,
  type EmailSender,
} from "../../lib/adapters.js";
import {
  assertEtagMatches,
  requireIfMatchDate,
  setEtagHeader,
} from "../../lib/optimistic-lock.js";
import type { TurnstileVerifier } from "../../lib/turnstile.js";
import type { createAuthGuards } from "../../plugins/auth-context.js";
import { createRateLimitHook } from "../../plugins/rate-limit.js";

const AdminCustomRequestStatusSchema = z
  .object({
    status: z.enum(["UNDER_REVIEW", "NEEDS_INFO", "REJECTED"]),
    adminNote: z.string().trim().max(2000).optional(),
  })
  .strict();

const QUOTE_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours

export interface CommissionRoutesDeps {
  env: AppEnv;
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  authGuards: ReturnType<typeof createAuthGuards>;
  turnstile: TurnstileVerifier;
  emailSender: EmailSender;
}

export function registerCommissionRoutes(
  app: FastifyInstance,
  deps: CommissionRoutesDeps
): void {
  const { env, prisma, redisBreaker, authGuards, turnstile, emailSender } = deps;

  // ==========================================================================
  // 1. CUSTOMER / GUEST CUSTOM COMMISSION REQUESTS
  // ==========================================================================
  app.post(
    "/v1/custom-requests",
    {
      preHandler: [
        createRateLimitHook(redisBreaker, {
          prefix: "custom_req",
          limit: 10,
          windowSeconds: 3600,
          keyFn: (req) => req.clientIp,
        }),
      ],
    },
    async (req, reply) => {
      await authGuards.resolveOptionalCustomer(req);
      if (req.customerAuth?.readOnly) {
        throw new AppError(403, "FORBIDDEN", "Mutations are forbidden during read-only impersonation.");
      }

      const body = CustomRequestSchema.parse(req.body);
      await turnstile.verify({
        token: body.turnstileToken,
        remoteIp: req.clientIp,
        expectedAction: "custom_request",
      });

      let customerId: string;
      if (req.customerAuth) {
        customerId = req.customerAuth.sub;
      } else {
        if (!body.customerEmail) {
          throw new AppError(400, "VALIDATION_ERROR", "customerEmail is required for guest custom requests.");
        }
        const existing = await prisma.customer.findUnique({
          where: { email: body.customerEmail },
        });
        if (existing?.deletedAt) {
          throw new AppError(409, "ACCOUNT_DELETION_PENDING", "Account deletion is pending for this email.");
        }
        const cus = existing
          ? existing
          : await prisma.customer.create({
              data: {
                email: body.customerEmail,
                name: body.customerName ?? null,
                isGuest: true,
              },
            });
        customerId = cus.id;
      }

      const created = await prisma.customRequest.create({
        data: {
          customerId,
          portfolioItemId: body.portfolioItemId ?? null,
          referenceUrl: body.referenceUrl,
          description: body.description,
          status: "REQUESTED",
        },
      });

      return reply.code(201).send({ data: created });
    }
  );

  app.get(
    "/v1/custom-requests",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const rows = await prisma.customRequest.findMany({
        where: { customerId: req.customerAuth!.sub },
        include: { quotes: { orderBy: { createdAt: "desc" } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      return reply.code(200).send({ data: rows });
    }
  );

  // Customer responds to NEEDS_INFO
  app.put(
    "/v1/custom-requests/:id",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const body = CustomRequestUpdateSchema.parse(req.body);

      const existing = await prisma.customRequest.findFirst({
        where: { id, customerId: req.customerAuth!.sub },
      });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Custom request not found.");
      if (existing.status !== "NEEDS_INFO") {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          "Custom request can only be updated while in NEEDS_INFO status."
        );
      }

      const updated = await prisma.customRequest.update({
        where: { id },
        data: {
          referenceUrl: body.referenceUrl,
          description: body.description,
          status: "UNDER_REVIEW",
        },
      });
      return reply.code(200).send({ data: updated });
    }
  );

  // ==========================================================================
  // 2. CUSTOMER QUOTE ACCEPTANCE & REVISION REQUESTS
  // ==========================================================================
  app.get(
    "/v1/quotes/:id",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const quote = await prisma.quote.findUnique({
        where: { id },
        include: {
          request: true,
          revisions: { orderBy: { revisionNumber: "asc" } },
          payments: true,
        },
      });
      if (!quote || quote.request.customerId !== req.customerAuth!.sub) {
        throw new AppError(404, "NOT_FOUND", "Quote not found.");
      }
      return reply.code(200).send({ data: quote });
    }
  );

  app.post(
    "/v1/quotes/:id/accept",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      QuoteAcceptSchema.parse(req.body);

      const quote = await prisma.quote.findUnique({
        where: { id },
        include: { request: true },
      });
      if (!quote || quote.request.customerId !== req.customerAuth!.sub) {
        throw new AppError(404, "NOT_FOUND", "Quote not found.");
      }
      if (quote.status !== "QUOTED") {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          "Only quotes in QUOTED status can be accepted."
        );
      }
      if (quote.expiresAt <= new Date()) {
        throw new AppError(409, "INVALID_STATE_TRANSITION", "This quote has expired.");
      }

      const updated = await prisma.quote.update({
        where: { id },
        data: {
          status: "ACCEPTED",
          acceptedNonRefundableTerms: true,
          acceptedAt: new Date(),
        },
      });
      return reply.code(200).send({ data: updated });
    }
  );

  app.post(
    "/v1/quotes/:id/request-revision",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const body = QuoteRequestRevisionSchema.parse(req.body);

      const quote = await prisma.quote.findUnique({
        where: { id },
        include: { request: true },
      });
      if (!quote || quote.request.customerId !== req.customerAuth!.sub) {
        throw new AppError(404, "NOT_FOUND", "Quote not found.");
      }
      if (quote.status !== "QUOTED") {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          "Revisions can only be requested while quote is in QUOTED status."
        );
      }

      const updated = await prisma.quote.update({
        where: { id },
        data: { status: "REVISION_REQUESTED" },
      });
      return reply.code(200).send({
        data: {
          ...updated,
          revisionNote: body.reason,
        },
      });
    }
  );

  // ==========================================================================
  // 3. ADMIN CUSTOM REQUESTS & TAX-LOCKED QUOTES
  // ==========================================================================
  const adminOnly = { preHandler: [authGuards.requireAdmin] };

  app.get("/v1/admin/custom-requests", adminOnly, async (_req, reply) => {
    const rows = await prisma.customRequest.findMany({
      include: {
        customer: { select: { id: true, email: true, name: true } },
        quotes: { orderBy: { createdAt: "desc" } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return reply.code(200).send({ data: rows });
  });

  app.put("/v1/admin/custom-requests/:id/status", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = AdminCustomRequestStatusSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.customRequest.findUnique({
        where: { id },
        include: { customer: true },
      });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Custom request not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.customRequest.updateMany({
        where: { id, updatedAt: existing.updatedAt },
        data: {
          status: body.status,
          adminNote: body.adminNote ?? existing.adminNote,
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Custom request modified concurrently.");

      const row = await tx.customRequest.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CUSTOM_REQUEST_STATUS_UPDATED",
        entityType: "CustomRequest",
        entityId: id,
        changesJson: { from: existing.status, to: body.status },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return { row, customerEmail: existing.customer.email };
    });

    if (body.status === "NEEDS_INFO") {
      await emailSender.send({
        to: updated.customerEmail,
        subject: stripEmailHeaderInjection("More details needed for your Craftique commission"),
        html: `<p>Our studio needs additional details for your custom request: ${escapeHtml(body.adminNote ?? "Please update your reference details.")}</p><p>Sign in at ${env.STOREFRONT_ORIGIN}/account/commissions to respond.</p>`,
        meta: { type: "CUSTOM_NEEDS_INFO", requestId: id },
      });
    }

    setEtagHeader(reply, updated.row.updatedAt);
    return reply.code(200).send({ data: updated.row });
  });

  // Create Tax-Locked Quote (server computes exact INR math)
  app.post("/v1/admin/quotes", adminOnly, async (req, reply) => {
    const body = QuoteCreateSchema.parse(req.body);
    const fin = computeQuoteFinancials({
      subtotalAmount: body.subtotalAmount,
      taxRateLocked: body.taxRateLocked,
      depositPct: body.depositPct,
    });

    const created = await prisma.$transaction(async (tx) => {
      const request = await tx.customRequest.findUnique({ where: { id: body.requestId } });
      if (!request) throw new AppError(404, "NOT_FOUND", "Custom request not found.");

      const quote = await tx.quote.create({
        data: {
          requestId: body.requestId,
          subtotalAmount: fin.subtotalAmount,
          taxRateLocked: fin.taxRateLocked,
          taxAmount: fin.taxAmount,
          totalAmount: fin.totalAmount,
          depositPct: fin.depositPct,
          depositAmount: fin.depositAmount,
          balanceAmount: fin.balanceAmount,
          status: "QUOTED",
          expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
        },
      });
      await tx.customRequest.update({
        where: { id: body.requestId },
        data: { status: "QUOTED" },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "QUOTE_CREATED",
        entityType: "Quote",
        entityId: quote.id,
        changesJson: fin as unknown as Record<string, string | number>,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return quote;
    });

    setEtagHeader(reply, created.updatedAt);
    return reply.code(201).send({ data: created });
  });

  // Revise Quote (Preserves immutable taxRateLocked; appends QuoteRevision)
  app.post("/v1/admin/quotes/:id/revise", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = QuoteReviseSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.quote.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Quote not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      if (existing.status !== "QUOTED" && existing.status !== "REVISION_REQUESTED") {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          "Quote financials cannot be revised once ACCEPTED."
        );
      }

      // Strictly preserve original taxRateLocked (FR-AD-007)
      const fin = computeQuoteFinancials({
        subtotalAmount: body.subtotalAmount,
        taxRateLocked: existing.taxRateLocked.toFixed(2),
        depositPct: body.depositPct,
      });

      const revCount = await tx.quoteRevision.count({ where: { quoteId: id } });
      await tx.quoteRevision.create({
        data: {
          quoteId: id,
          revisionNumber: revCount + 1,
          previousTotalAmount: existing.totalAmount,
          newTotalAmount: fin.totalAmount,
          reason: body.reason,
          requestedBy: "ADMIN",
        },
      });

      const res = await tx.quote.updateMany({
        where: { id, updatedAt: existing.updatedAt },
        data: {
          subtotalAmount: fin.subtotalAmount,
          taxAmount: fin.taxAmount,
          totalAmount: fin.totalAmount,
          depositPct: fin.depositPct,
          depositAmount: fin.depositAmount,
          balanceAmount: fin.balanceAmount,
          status: "QUOTED",
          expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Quote modified concurrently.");

      const row = await tx.quote.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "QUOTE_REVISED",
        entityType: "Quote",
        entityId: id,
        changesJson: {
          revisionNumber: revCount + 1,
          taxRateLocked: existing.taxRateLocked.toFixed(2),
          newTotalAmount: fin.totalAmount,
        },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return reply.code(200).send({ data: updated });
  });

  // Admin Quote Production Lifecycle (DEPOSIT_PAID -> IN_PRODUCTION -> FINAL_PAYMENT_PENDING)
  app.put("/v1/admin/quotes/:id/status", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = z
      .object({
        status: z.enum(["IN_PRODUCTION", "FINAL_PAYMENT_PENDING", "COMPLETED"]),
        trackingNumber: z.string().trim().min(3).max(120).optional(),
        carrierName: z.string().trim().min(2).max(80).optional(),
      })
      .strict()
      .parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.quote.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Quote not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const allowed =
        (existing.status === "DEPOSIT_PAID" && body.status === "IN_PRODUCTION") ||
        (existing.status === "IN_PRODUCTION" && body.status === "FINAL_PAYMENT_PENDING") ||
        (existing.status === "FINAL_PAYMENT_PENDING" &&
          body.status === "COMPLETED" &&
          existing.depositPct === 100);

      if (!allowed) {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          `Cannot transition Quote from ${existing.status} to ${body.status}.`
        );
      }

      const res = await tx.quote.updateMany({
        where: { id, updatedAt: existing.updatedAt },
        data: {
          status: body.status,
          ...(body.trackingNumber ? { trackingNumber: body.trackingNumber } : {}),
          ...(body.carrierName ? { carrierName: body.carrierName } : {}),
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Quote modified concurrently.");

      const row = await tx.quote.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "QUOTE_STATUS_UPDATED",
        entityType: "Quote",
        entityId: id,
        changesJson: { from: existing.status, to: row.status },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return reply.code(200).send({ data: updated });
  });
}