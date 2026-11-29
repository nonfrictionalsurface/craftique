import crypto from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyCookie from "@fastify/cookie";
import { ZodError } from "zod";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { AppEnv } from "./config/env.js";
import { createLoggerConfig } from "./config/logger.js";
import { createPrismaClient } from "./config/prisma.js";
import { createRedisClient, RedisCircuitBreaker } from "./config/redis.js";
import { AppError } from "./lib/errors.js";
import { JwtKeyring } from "./lib/crypto.js";
import {
  DefaultGoogleOAuthAdapter,
  DevLogEmailSender,
  type EmailSender,
  type GoogleOAuthAdapter,
} from "./lib/adapters.js";
import {
  InMemoryR2StorageAdapter,
  type R2StorageAdapter,
} from "./lib/r2-client.js";
import {
  HttpStorefrontRevalidator,
  type StorefrontRevalidator,
} from "./lib/revalidate.js";
import { MockPaymentProvider, type PaymentProvider } from "./lib/payments.js";
import { MockTurnstileVerifier, type TurnstileVerifier } from "./lib/turnstile.js";
import { WebhookQueueRuntime } from "./workers/webhook-processor.js";
import { registerSecurityCore } from "./plugins/security-core.js";
import { registerIdempotencyCacheHook } from "./plugins/idempotency.js";
import { createAuthGuards } from "./plugins/auth-context.js";
import { registerCustomerAuthRoutes } from "./modules/auth/customer-auth.routes.js";
import { registerAdminAuthRoutes } from "./modules/auth/admin-auth.routes.js";
import { registerPublicCatalogRoutes } from "./modules/catalog/public-catalog.routes.js";
import { registerAdminContentRoutes } from "./modules/admin/admin-content.routes.js";
import { registerAdminExperienceRoutes } from "./modules/admin/admin-experience.routes.js";
import { registerCartRoutes } from "./modules/commerce/cart.routes.js";
import { registerCheckoutRoutes } from "./modules/commerce/checkout.routes.js";
import { webhookRoutesPlugin } from "./modules/commerce/webhook.routes.js";
import { registerOrderRoutes } from "./modules/commerce/orders.routes.js";
import { registerPdfRoutes } from "./modules/commerce/pdf.routes.js";
import { registerCommissionRoutes } from "./modules/commissions/commissions.routes.js";
import { registerCronRoutes } from "./modules/system/cron.routes.js";

export interface AppDependencies {
  env: AppEnv;
  prisma?: PrismaClient;
  redisBreaker?: RedisCircuitBreaker;
  emailSender?: EmailSender;
  googleOAuth?: GoogleOAuthAdapter;
  r2Client?: R2StorageAdapter;
  revalidator?: StorefrontRevalidator;
  paymentProvider?: PaymentProvider;
  turnstile?: TurnstileVerifier;
  webhookQueueName?: string;
}

export interface CraftiqueAppContext {
  app: FastifyInstance;
  env: AppEnv;
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  keyring: JwtKeyring;
  authGuards: ReturnType<typeof createAuthGuards>;
  webhookRuntime: WebhookQueueRuntime;
  close: () => Promise<void>;
}

export async function buildApp(deps: AppDependencies): Promise<CraftiqueAppContext> {
  const { env } = deps;
  const ownsPrisma = !deps.prisma;
  const ownsRedis = !deps.redisBreaker;

  const prisma = deps.prisma ?? createPrismaClient(env.DATABASE_URL);
  const redisBreaker =
    deps.redisBreaker ?? new RedisCircuitBreaker(createRedisClient(env.REDIS_URL));
  const keyring = new JwtKeyring(env);
  const emailSender = deps.emailSender ?? new DevLogEmailSender();
  const googleOAuth = deps.googleOAuth ?? new DefaultGoogleOAuthAdapter(env);
  const r2Client = deps.r2Client ?? new InMemoryR2StorageAdapter();
  const revalidator = deps.revalidator ?? new HttpStorefrontRevalidator(env);
  const paymentProvider = deps.paymentProvider ?? new MockPaymentProvider();
  const turnstile = deps.turnstile ?? new MockTurnstileVerifier();

  const webhookRuntime = new WebhookQueueRuntime({
    redisUrl: env.REDIS_URL,
    prisma,
    redisBreaker,
    paymentProvider,
    emailSender,
    queueName: deps.webhookQueueName,
  });

  const app = Fastify({
    logger: createLoggerConfig(env.NODE_ENV === "test" ? "silent" : "info"),
    genReqId: () => crypto.randomUUID(),
    bodyLimit: 10 * 1024, // 10 KB standard JSON limit (09 §4)
    onProtoPoisoning: "error",
    onConstructorPoisoning: "error",
    trustProxy: false,
  });

  await app.register(fastifyCookie);

  registerSecurityCore(app, env);
  registerIdempotencyCacheHook(app, redisBreaker);
  const authGuards = createAuthGuards({ env, keyring, redisBreaker });

  // Canonical Error Envelope Serializer (07 §4.1)
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({
        error: err.code,
        message: err.message,
        requestId: req.id,
        ...(err.details ? { details: err.details } : {}),
      });
    }

    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "Request validation failed.",
        requestId: req.id,
        details: err.issues.map((i) => ({
          field: i.path.join(".") || "body",
          issue: i.message,
        })),
      });
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2002") {
        return reply.code(409).send({
          error: "CONFLICT",
          message: "A resource with the same unique identifier already exists.",
          requestId: req.id,
        });
      }
      if (err.code === "P2003") {
        return reply.code(400).send({
          error: "VALIDATION_ERROR",
          message: "Referenced resource does not exist.",
          requestId: req.id,
        });
      }
    }

    const fastifyErr = err as { statusCode?: number; code?: string };
    if (fastifyErr.code === "FST_ERR_CTP_BODY_TOO_LARGE" || fastifyErr.statusCode === 413) {
      return reply.code(413).send({
        error: "PAYLOAD_TOO_LARGE",
        message: "Request payload exceeds the size limit.",
        requestId: req.id,
      });
    }

    if (fastifyErr.code === "FST_ERR_CTP_INVALID_JSON_BODY" || fastifyErr.statusCode === 400) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "Malformed JSON payload.",
        requestId: req.id,
      });
    }

    req.log.error({ err }, "Unhandled server error");
    return reply.code(500).send({
      error: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred.",
      requestId: req.id,
    });
  });

  // Public Health Probe (07 §8.3)
  app.get("/v1/health", async (req, reply) => {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const redisOk = await redisBreaker.pingHealthy();

    if (!dbOk || !redisOk) {
      return reply.code(503).send({
        error: "SERVICE_UNAVAILABLE",
        message: "Dependency degraded",
        requestId: req.id,
      });
    }

    return reply.code(200).send({
      data: {
        status: "ok",
        database: "up",
        redis: "up",
      },
    });
  });

  // Phase 3 Routes
  registerCustomerAuthRoutes(app, {
    env,
    prisma,
    redisBreaker,
    keyring,
    authGuards,
    emailSender,
    googleOAuth,
  });
  registerAdminAuthRoutes(app, {
    env,
    prisma,
    redisBreaker,
    keyring,
    authGuards,
  });

  // Phase 4 Routes
  registerPublicCatalogRoutes(app, { prisma });
  registerAdminContentRoutes(app, {
    env,
    prisma,
    authGuards,
    r2Client,
    revalidator,
  });
  registerAdminExperienceRoutes(app, {
    prisma,
    authGuards,
    r2Client,
    revalidator,
  });

  // Phase 5 Routes
  registerCartRoutes(app, { env, prisma, redisBreaker, authGuards });
  registerCheckoutRoutes(app, {
    env,
    prisma,
    redisBreaker,
    authGuards,
    paymentProvider,
  });
  await app.register(webhookRoutesPlugin, {
    prisma,
    paymentProvider,
    webhookRuntime,
  });
  registerOrderRoutes(app, {
    prisma,
    redisBreaker,
    authGuards,
    paymentProvider,
  });

  // Phase 6 Routes: Custom Commissions, Tax-Locked Quotes, L3 Crons & On-Demand PDFs
  registerCommissionRoutes(app, {
    env,
    prisma,
    redisBreaker,
    authGuards,
    turnstile,
    emailSender,
  });
  registerCronRoutes(app, { prisma, emailSender, r2Client });
  registerPdfRoutes(app, { prisma, redisBreaker, authGuards });

  const close = async () => {
    await webhookRuntime.close();
    await app.close();
    if (ownsPrisma) await prisma.$disconnect();
    if (ownsRedis) await redisBreaker.client.quit();
  };

  return {
    app,
    env,
    prisma,
    redisBreaker,
    keyring,
    authGuards,
    webhookRuntime,
    close,
  };
}