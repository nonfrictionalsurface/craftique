import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import { renderDocumentPdf } from "../../lib/pdf.js";
import type { createAuthGuards } from "../../plugins/auth-context.js";
import { createRateLimitHook } from "../../plugins/rate-limit.js";

export interface PdfRoutesDeps {
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  authGuards: ReturnType<typeof createAuthGuards>;
}

/**
 * On-demand PDF Receipts & Invoices (09 §7.2):
 * Enforces 5 req / min / user rate cap + in-process concurrency semaphore (max = 2).
 */
export function registerPdfRoutes(
  app: FastifyInstance,
  deps: PdfRoutesDeps
): void {
  const { prisma, redisBreaker, authGuards } = deps;

  const pdfRateLimit = createRateLimitHook(redisBreaker, {
    prefix: "pdf_gen",
    limit: 5,
    windowSeconds: 60,
    keyFn: (req) => req.customerAuth?.sub ?? req.clientIp,
  });

  // 1. GET /v1/orders/:id/receipt
  app.get(
    "/v1/orders/:id/receipt",
    { preHandler: [authGuards.requireCustomer, pdfRateLimit] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const order = await prisma.order.findFirst({
        where: { id, customerId: req.customerAuth!.sub },
        include: { items: true },
      });
      if (!order) throw new AppError(404, "NOT_FOUND", "Order not found.");

      const pdfBuffer = await renderDocumentPdf({
        title: `Craftique Tax Receipt — ${order.orderNumber}`,
        subtitle: `Status: ${order.status} | Date: ${order.createdAt.toISOString().slice(0, 10)}`,
        lines: [
          ...order.items.map(
            (i) =>
              `${i.productTitleSnapshot} (${i.variantLabelSnapshot}) x${i.quantity} — INR ${i.unitPriceSnapshot.toFixed(2)}`
          ),
          `Packaging: ${order.packagingNameSnapshot ?? "Standard"} — INR ${order.packagingPriceSnapshot.toFixed(2)}`,
          `Subtotal: INR ${order.subtotalAmount.toFixed(2)}`,
          `GST (${order.taxRateLocked.toFixed(2)}%): INR ${order.taxAmount.toFixed(2)}`,
          `Total Paid: INR ${order.totalAmount.toFixed(2)}`,
        ],
      });

      reply.header("Content-Type", "application/pdf");
      reply.header("Content-Disposition", `attachment; filename="${order.orderNumber}-receipt.pdf"`);
      return reply.code(200).send(pdfBuffer);
    }
  );

  // 2. GET /v1/quotes/:id/invoice
  app.get(
    "/v1/quotes/:id/invoice",
    { preHandler: [authGuards.requireCustomer, pdfRateLimit] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const quote = await prisma.quote.findUnique({
        where: { id },
        include: { request: true },
      });
      if (!quote || quote.request.customerId !== req.customerAuth!.sub) {
        throw new AppError(404, "NOT_FOUND", "Quote not found.");
      }

      const pdfBuffer = await renderDocumentPdf({
        title: `Craftique Commission Invoice — ${quote.quoteNumber}`,
        subtitle: `Status: ${quote.status} | Locked GST: ${quote.taxRateLocked.toFixed(2)}%`,
        lines: [
          `Subtotal: INR ${quote.subtotalAmount.toFixed(2)}`,
          `Tax (${quote.taxRateLocked.toFixed(2)}%): INR ${quote.taxAmount.toFixed(2)}`,
          `Total Quote: INR ${quote.totalAmount.toFixed(2)}`,
          `Deposit (${quote.depositPct}%): INR ${quote.depositAmount.toFixed(2)}`,
          `Final Balance: INR ${quote.balanceAmount.toFixed(2)}`,
        ],
      });

      reply.header("Content-Type", "application/pdf");
      reply.header("Content-Disposition", `attachment; filename="${quote.quoteNumber}-invoice.pdf"`);
      return reply.code(200).send(pdfBuffer);
    }
  );
}