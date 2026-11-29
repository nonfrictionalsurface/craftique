import type { FastifyInstance } from "fastify";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { PaymentGateway } from "@craftique/shared";
import type { PaymentProvider } from "../../lib/payments.js";
import type { WebhookQueueRuntime } from "../../workers/webhook-processor.js";

export interface WebhookRoutesDeps {
  prisma: PrismaClient;
  paymentProvider: PaymentProvider;
  webhookRuntime: WebhookQueueRuntime;
}

/**
 * Scoped Fastify plugin with 1 MB body cap and untouched raw Buffer parser
 * so Stripe & Razorpay HMAC verification NEVER re-serializes JSON (09 §6).
 */
export async function webhookRoutesPlugin(
  app: FastifyInstance,
  deps: WebhookRoutesDeps
): Promise<void> {
  const { prisma, paymentProvider, webhookRuntime } = deps;

  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer", bodyLimit: 1024 * 1024 },
    (_req, body, done) => {
      done(null, body);
    }
  );

  async function handleGatewayWebhook(
    gateway: PaymentGateway,
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
    clientIp: string,
    requestId: string
  ) {
    const verified = paymentProvider.verifyWebhook(gateway, rawBody, headers, clientIp);

    try {
      await prisma.webhookEvent.create({
        data: {
          id: verified.eventId,
          gateway,
          eventType: verified.rawEventType,
          status: "QUEUED",
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        // Idempotent duplicate delivery -> acknowledge 200 OK without re-enqueueing
        return { duplicate: true, eventId: verified.eventId };
      }
      throw err;
    }

    // Enqueue strictly PII-free payload to BullMQ (< 100ms Ack + Queue)
    await webhookRuntime.enqueue({
      webhookEventId: verified.eventId,
      gateway,
      normalizedType: verified.normalizedType,
      ...(verified.gatewaySessionId ? { gatewaySessionId: verified.gatewaySessionId } : {}),
      ...(verified.gatewayTxId ? { gatewayTxId: verified.gatewayTxId } : {}),
      ...(verified.amountPaisa !== undefined
        ? { amountPaisa: verified.amountPaisa.toString() }
        : {}),
      ...(verified.currency ? { currency: verified.currency } : {}),
      requestId,
    });

    return { duplicate: false, eventId: verified.eventId };
  }

  app.post("/v1/webhooks/stripe", async (req, reply) => {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
    const out = await handleGatewayWebhook(
      "STRIPE",
      rawBody,
      req.headers,
      req.clientIp,
      req.id
    );
    return reply.code(200).send({ data: out });
  });

  app.post("/v1/webhooks/razorpay", async (req, reply) => {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
    const out = await handleGatewayWebhook(
      "RAZORPAY",
      rawBody,
      req.headers,
      req.clientIp,
      req.id
    );
    return reply.code(200).send({ data: out });
  });
}