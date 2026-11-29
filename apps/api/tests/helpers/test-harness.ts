import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import type { RevalidateTag } from "@craftique/shared";
import { parseEnv } from "../../src/config/env.js";
import { createPrismaClient } from "../../src/config/prisma.js";
import { createRedisClient, RedisCircuitBreaker } from "../../src/config/redis.js";
import { buildApp } from "../../src/app.js";
import type { EmailMessage, EmailSender, GoogleOAuthAdapter } from "../../src/lib/adapters.js";
import { InMemoryR2StorageAdapter } from "../../src/lib/r2-client.js";
import type { RevalidateResult, StorefrontRevalidator } from "../../src/lib/revalidate.js";
import { MockPaymentProvider } from "../../src/lib/payments.js";
import { MockTurnstileVerifier } from "../../src/lib/turnstile.js";
import { randomToken } from "../../src/lib/crypto.js";
import { COOKIE_NAMES } from "../../src/plugins/auth-context.js";

export class CapturingEmailSender implements EmailSender {
  public readonly sent: EmailMessage[] = [];
  public failNext = false;

  async send(msg: EmailMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("SIMULATED_RESEND_500");
    }
    this.sent.push(msg);
  }
  clear(): void {
    this.sent.length = 0;
    this.failNext = false;
  }
}

export class MockStorefrontRevalidator implements StorefrontRevalidator {
  public readonly calls: RevalidateTag[][] = [];
  public failNext = false;

  async revalidate(tags: RevalidateTag[]): Promise<RevalidateResult> {
    this.calls.push(tags);
    if (this.failNext) {
      this.failNext = false;
      return { ok: false, error: "SIMULATED_EDGE_TIMEOUT" };
    }
    return { ok: true };
  }

  clear(): void {
    this.calls.length = 0;
    this.failNext = false;
  }
}

export function extractCookies(headers: Record<string, unknown>): Record<string, string> {
  const raw = headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const map: Record<string, string> = {};
  for (const entry of list) {
    const first = entry.split(";")[0] ?? "";
    const eq = first.indexOf("=");
    if (eq > 0) {
      map[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return map;
}

export function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([, v]) => v.length > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

export async function createTestHarness(opts?: {
  googleOAuth?: GoogleOAuthAdapter;
}) {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    "postgresql://craftique_app:craftique_app_dev_pass@127.0.0.1:5433/craftique_test?schema=public&connection_limit=7&pool_timeout=5";
  const adminDbUrl =
    process.env.TEST_ADMIN_DATABASE_URL ??
    "postgresql://craftique_migrator:craftique_migrator_dev_pass@127.0.0.1:5433/craftique_test?schema=public";

  const env = parseEnv({
    ...process.env,
    NODE_ENV: "test",
    DATABASE_URL: testDbUrl,
  });

  const prisma = createPrismaClient(testDbUrl);
  const adminPrisma = createPrismaClient(adminDbUrl);
  const redisBreaker = new RedisCircuitBreaker(createRedisClient(env.REDIS_URL));
  const emailSender = new CapturingEmailSender();
  const r2Client = new InMemoryR2StorageAdapter();
  const revalidator = new MockStorefrontRevalidator();
  const paymentProvider = new MockPaymentProvider();
  const turnstile = new MockTurnstileVerifier();

  const ctx = await buildApp({
    env,
    prisma,
    redisBreaker,
    emailSender,
    googleOAuth: opts?.googleOAuth,
    r2Client,
    revalidator,
    paymentProvider,
    turnstile,
    webhookQueueName: `crq-wh-test-${crypto.randomBytes(4).toString("hex")}`,
  });

  const resetState = async () => {
    await adminPrisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "Refund", "Payment", "GuestAccessToken", "OrderItem", "Order",
        "QuoteRevision", "Quote", "CustomRequest", "InventoryHistory",
        "Variant", "Product", "Category", "PackagingOption",
        "CustomerRefreshToken", "CustomerAddress", "Customer",
        "AdminBackupCode", "AuditLog", "Admin",
        "ThemeSetting", "PortfolioItem", "PopupCampaign", "CmsPage", "WebhookEvent"
      RESTART IDENTITY CASCADE;
    `);
    await redisBreaker.client.flushdb();
    redisBreaker.forceStateForTest("CLOSED");
    emailSender.clear();
    r2Client.objects.clear();
    revalidator.clear();
    paymentProvider.clear();
    turnstile.clear();
    ctx.webhookRuntime.enqueuedPayloads.length = 0;
  };

  const storefrontHeaders = (ip = "203.0.113.10") => ({
    "x-craftique-proxy-secret": env.CRAFTIQUE_PROXY_SECRET,
    "x-craftique-surface": "storefront",
    "x-craftique-client-ip": ip,
  });

  const adminHeaders = (ip = "203.0.113.20") => ({
    "x-craftique-proxy-secret": env.CRAFTIQUE_PROXY_SECRET,
    "x-craftique-surface": "admin",
    "x-craftique-client-ip": ip,
    "x-requested-with": "XMLHttpRequest",
    origin: env.ADMIN_ORIGIN,
  });

  const cronHeaders = () => ({
    "x-system-api-key": env.SYSTEM_CRON_KEY,
  });

  const seedAdminSession = async (email = "owner@craftique.com") => {
    const admin = await ctx.prisma.admin.create({
      data: { email, passwordHash: "seeded-test-hash", totpEnabled: true },
    });
    const { token, jti } = await ctx.keyring.sign(
      { sub: admin.id, role: "L2_ADMIN" },
      3600
    );
    await ctx.redisBreaker.client.set(`admin:sess:${jti}`, admin.id, "EX", 900);
    return {
      admin,
      cookie: `${COOKIE_NAMES.ADMIN_ACCESS}=${token}`,
    };
  };

  const seedCustomerSession = async (email: string, name = "Buyer") => {
    const customer = await ctx.prisma.customer.create({
      data: { email, name, isGuest: false },
    });
    const { token } = await ctx.keyring.sign(
      { sub: customer.id, role: "L1_CUSTOMER" },
      3600
    );
    const csrf = randomToken(32);
    return {
      customer,
      csrf,
      cookie: `${COOKIE_NAMES.CUSTOMER_ACCESS}=${token}; ${COOKIE_NAMES.CUSTOMER_CSRF}=${csrf}`,
    };
  };

  const destroy = async () => {
    await ctx.close();
    await prisma.$disconnect();
    await adminPrisma.$disconnect();
    await redisBreaker.client.quit();
  };

  return {
    ctx,
    env,
    adminPrisma,
    emailSender,
    r2Client,
    revalidator,
    paymentProvider,
    turnstile,
    resetState,
    storefrontHeaders,
    adminHeaders,
    cronHeaders,
    seedAdminSession,
    seedCustomerSession,
    destroy,
  };
}