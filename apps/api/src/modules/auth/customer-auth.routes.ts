import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { CustomerAddressSchema } from "@craftique/shared";
import type { AppEnv } from "../../config/env.js";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import {
  JwtKeyring,
  randomToken,
  safeEqual,
  sha256Hex,
  signCookieValue,
  verifyCookieValue,
} from "../../lib/crypto.js";
import {
  clearCustomerAuthCookies,
  clearOAuthStateCookie,
  setCustomerAuthCookies,
  setOAuthStateCookie,
} from "../../lib/cookies.js";
import {
  escapeHtml,
  stripEmailHeaderInjection,
  type EmailSender,
  type GoogleOAuthAdapter,
} from "../../lib/adapters.js";
import { mergeGuestCartToCustomer } from "../../lib/cart-merge.js";
import { COOKIE_NAMES, type createAuthGuards } from "../../plugins/auth-context.js";
import { createRateLimitHook } from "../../plugins/rate-limit.js";

const MagicLinkRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    name: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

const MagicLinkVerifySchema = z
  .object({
    token: z.string().trim().min(32).max(128),
  })
  .strict();

const ImpersonateExchangeSchema = z
  .object({
    code: z.string().trim().min(32).max(128),
  })
  .strict();

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ACCESS_TTL_SECONDS = 15 * 60;
const MAGIC_TTL_SECONDS = 15 * 60;

export interface CustomerAuthDeps {
  env: AppEnv;
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  keyring: JwtKeyring;
  authGuards: ReturnType<typeof createAuthGuards>;
  emailSender: EmailSender;
  googleOAuth: GoogleOAuthAdapter;
}

export function registerCustomerAuthRoutes(
  app: FastifyInstance,
  deps: CustomerAuthDeps
): void {
  const { env, prisma, redisBreaker, keyring, authGuards, emailSender, googleOAuth } = deps;

  async function issueFullCustomerSession(
    req: FastifyRequest,
    reply: FastifyReply,
    customerId: string
  ) {
    const rawRefresh = randomToken(32);
    const csrfToken = randomToken(32);
    const familyId = crypto.randomUUID();

    await prisma.customerRefreshToken.create({
      data: {
        customerId,
        tokenFamilyId: familyId,
        tokenHash: sha256Hex(rawRefresh),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });

    const { token: accessToken } = await keyring.sign(
      { sub: customerId, role: "L1_CUSTOMER" },
      ACCESS_TTL_SECONDS
    );

    await mergeGuestCartToCustomer(redisBreaker, req.guestSessionId, customerId);
    setCustomerAuthCookies(reply, {
      accessToken,
      refreshToken: rawRefresh,
      csrfToken,
    });
  }

  // 1. POST /v1/auth/magic-link (Uniform 200 anti-enumeration + email caps)
  app.post(
    "/v1/auth/magic-link",
    {
      preHandler: [
        createRateLimitHook(redisBreaker, {
          prefix: "magic_ip",
          limit: 5,
          windowSeconds: 3600,
          keyFn: (req) => req.clientIp,
        }),
      ],
    },
    async (req, reply) => {
      const body = MagicLinkRequestSchema.parse(req.body);
      const emailKey = `rl:email_cap:${sha256Hex(body.email)}`;
      const emailCount = await redisBreaker.exec(async (r) => {
        const c = await r.incr(emailKey);
        if (c === 1) await r.expire(emailKey, 60);
        return c;
      });

      const isDemoEmail =
        process.env.NODE_ENV !== "test" &&
        !process.env.RESEND_API_KEY &&
        !process.env.SMTP_HOST;
      let demoVerifyPath: string | undefined;

      if (emailCount <= (isDemoEmail ? 5 : 1)) {
        const rawToken = randomToken(32);
        const tokenHash = sha256Hex(rawToken);
        await redisBreaker.exec((r) =>
          r.set(
            `magic:${tokenHash}`,
            JSON.stringify({ email: body.email, name: body.name ?? null }),
            "EX",
            MAGIC_TTL_SECONDS
          )
        );
        const link = `${env.STOREFRONT_ORIGIN}/auth/verify#token=${rawToken}`;
        if (isDemoEmail) {
          demoVerifyPath = `/auth/verify#token=${rawToken}`;
        }
        await emailSender.send({
          to: body.email,
          subject: stripEmailHeaderInjection("Your Craftique Sign-In Link"),
          html: `<p>Hello${body.name ? ` ${escapeHtml(body.name)}` : ""},</p><p>Click to sign in: <a href="${link}">${link}</a> (expires in 15 minutes).</p>`,
          meta: { type: "MAGIC_LINK", rawToken },
        });
      }

      return reply.code(200).send({
        data: {
          message: isDemoEmail
            ? "Demo sign-in link generated below (no real email is sent in the hosted demo)."
            : "If your email is eligible, a sign-in link has been sent.",
          ...(demoVerifyPath ? { demoVerifyPath } : {}),
        },
      });
    }
  );

  // 2. POST /v1/auth/magic-link/verify (Single-use GETDEL, claims guest orders, merges cart)
  app.post("/v1/auth/magic-link/verify", async (req, reply) => {
    await authGuards.resolveOptionalCustomer(req);
    const body = MagicLinkVerifySchema.parse(req.body);
    const redisKey = `magic:${sha256Hex(body.token)}`;

    const rawRecord = await redisBreaker.exec((r) => r.getdel(redisKey));
    if (!rawRecord) {
      throw new AppError(401, "UNAUTHORIZED", "Magic link is invalid or has expired.");
    }

    const payload = JSON.parse(rawRecord) as { email: string; name: string | null };
    const existing = await prisma.customer.findUnique({
      where: { email: payload.email },
    });

    if (existing?.deletedAt) {
      throw new AppError(
        409,
        "ACCOUNT_DELETION_PENDING",
        "This account is scheduled for permanent deletion and cannot sign in."
      );
    }

    const customer = existing
      ? await prisma.customer.update({
          where: { id: existing.id },
          data: {
            isGuest: false,
            ...(existing.name ? {} : payload.name ? { name: payload.name } : {}),
          },
        })
      : await prisma.customer.create({
          data: {
            email: payload.email,
            name: payload.name,
            isGuest: false,
          },
        });

    await issueFullCustomerSession(req, reply, customer.id);
    return reply.code(200).send({
      data: {
        customer: {
          id: customer.id,
          email: customer.email,
          name: customer.name,
          isGuest: customer.isGuest,
        },
      },
    });
  });

  // 3. GET /v1/auth/google/start (PKCE S256 + SameSite=Lax signed cookie + 302 redirect)
  app.get("/v1/auth/google/start", async (req, reply) => {
    const hasRealGoogleOAuth = Boolean(
      process.env.GOOGLE_OAUTH_CLIENT_ID &&
        process.env.GOOGLE_OAUTH_CLIENT_SECRET &&
        process.env.GOOGLE_OAUTH_CLIENT_ID !== "dev-google-client-id"
    );
    if (!hasRealGoogleOAuth && process.env.NODE_ENV !== "test") {
      await authGuards.resolveOptionalCustomer(req);
      const demoEmail = "demo.shopper@craftique.com";
      const existing = await prisma.customer.findUnique({ where: { email: demoEmail } });
      const customer = existing
        ? await prisma.customer.update({
            where: { id: existing.id },
            data: { isGuest: false, deletedAt: null, name: existing.name ?? "Demo Shopper" },
          })
        : await prisma.customer.create({
            data: { email: demoEmail, name: "Demo Shopper", isGuest: false },
          });
      await issueFullCustomerSession(req, reply, customer.id);
      return reply.code(302).redirect(`${env.STOREFRONT_ORIGIN}/account`);
    }
    const state = randomToken(32);
    const codeVerifier = randomToken(32);
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier, "utf8")
      .digest("base64url");

    const signed = signCookieValue(
      Buffer.from(JSON.stringify({ state, codeVerifier })).toString("base64url"),
      env.COOKIE_SIGNING_SECRET
    );
    setOAuthStateCookie(reply, signed);
    const authUrl = googleOAuth.buildAuthorizeUrl({ state, codeChallenge });
    return reply.code(302).redirect(authUrl);
  });

  // 4. GET /v1/auth/google/callback
  app.get("/v1/auth/google/callback", async (req, reply) => {
    await authGuards.resolveOptionalCustomer(req);
    const query = z
      .object({
        code: z.string().min(1),
        state: z.string().min(1),
      })
      .strict()
      .parse(req.query);

    const rawOAuthCookie = req.cookies[COOKIE_NAMES.OAUTH_STATE];
    clearOAuthStateCookie(reply);
    if (!rawOAuthCookie) {
      if (process.env.NODE_ENV !== "test") {
        return reply.code(302).redirect(`${env.STOREFRONT_ORIGIN}/login?error=oauth_failed`);
      }
      throw new AppError(401, "UNAUTHORIZED", "Missing OAuth state cookie.");
    }
    const verified = verifyCookieValue(rawOAuthCookie, env.COOKIE_SIGNING_SECRET);
    if (!verified) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid OAuth state signature.");
    }
    const stored = JSON.parse(
      Buffer.from(verified, "base64url").toString("utf8")
    ) as { state: string; codeVerifier: string };

    if (!safeEqual(stored.state, query.state)) {
      throw new AppError(401, "UNAUTHORIZED", "OAuth state mismatch.");
    }

    const profile = await googleOAuth.exchangeCode({
      code: query.code,
      codeVerifier: stored.codeVerifier,
    });
    const email = profile.email.trim().toLowerCase();

    const existing =
      (await prisma.customer.findUnique({ where: { googleSub: profile.sub } })) ??
      (await prisma.customer.findUnique({ where: { email } }));

    if (existing?.deletedAt) {
      throw new AppError(
        409,
        "ACCOUNT_DELETION_PENDING",
        "This account is scheduled for permanent deletion and cannot sign in."
      );
    }

    const customer = existing
      ? await prisma.customer.update({
          where: { id: existing.id },
          data: {
            googleSub: profile.sub,
            isGuest: false,
            ...(existing.name ? {} : profile.name ? { name: profile.name } : {}),
          },
        })
      : await prisma.customer.create({
          data: {
            email,
            name: profile.name ?? null,
            googleSub: profile.sub,
            isGuest: false,
          },
        });

    await issueFullCustomerSession(req, reply, customer.id);
    return reply.code(302).redirect(`${env.STOREFRONT_ORIGIN}/account`);
  });

  // 5. POST /v1/auth/refresh (Token rotation + reuse-detection family revocation)
  app.post("/v1/auth/refresh", async (req, reply) => {
    const rawRefresh = req.cookies[COOKIE_NAMES.CUSTOMER_REFRESH];
    if (!rawRefresh) {
      throw new AppError(401, "UNAUTHORIZED", "Missing refresh token.");
    }

    const tokenHash = sha256Hex(rawRefresh);
    const existing = await prisma.customerRefreshToken.findUnique({
      where: { tokenHash },
      include: { customer: true },
    });

    if (!existing) {
      clearCustomerAuthCookies(reply);
      throw new AppError(401, "UNAUTHORIZED", "Invalid refresh token.");
    }

    // Reuse detection: previously revoked/replaced token triggers full family wipe
    if (existing.revokedAt || existing.replacedByTokenId) {
      await prisma.customerRefreshToken.updateMany({
        where: { tokenFamilyId: existing.tokenFamilyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      clearCustomerAuthCookies(reply);
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "Refresh token reuse detected; session family revoked."
      );
    }

    if (existing.expiresAt <= new Date() || existing.customer.deletedAt) {
      clearCustomerAuthCookies(reply);
      throw new AppError(401, "UNAUTHORIZED", "Refresh token expired or account inactive.");
    }

    const nextRawRefresh = randomToken(32);
    const nextCsrf = randomToken(32);

    await prisma.$transaction(async (tx) => {
      const nextRow = await tx.customerRefreshToken.create({
        data: {
          customerId: existing.customerId,
          tokenFamilyId: existing.tokenFamilyId,
          tokenHash: sha256Hex(nextRawRefresh),
          expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        },
      });
      await tx.customerRefreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedByTokenId: nextRow.id },
      });
    });

    const { token: accessToken } = await keyring.sign(
      { sub: existing.customerId, role: "L1_CUSTOMER" },
      ACCESS_TTL_SECONDS
    );
    setCustomerAuthCookies(reply, {
      accessToken,
      refreshToken: nextRawRefresh,
      csrfToken: nextCsrf,
    });

    return reply.code(200).send({ data: { refreshed: true } });
  });

  // 6. POST /v1/auth/logout
  app.post("/v1/auth/logout", async (req, reply) => {
    await authGuards.resolveOptionalCustomer(req);
    if (req.customerAuth) {
      await redisBreaker.exec((r) =>
        r.set(`blocklist:jti:${req.customerAuth!.jti}`, "1", "EX", ACCESS_TTL_SECONDS)
      );
    }
    const rawRefresh = req.cookies[COOKIE_NAMES.CUSTOMER_REFRESH];
    if (rawRefresh) {
      const row = await prisma.customerRefreshToken.findUnique({
        where: { tokenHash: sha256Hex(rawRefresh) },
      });
      if (row) {
        await prisma.customerRefreshToken.updateMany({
          where: { tokenFamilyId: row.tokenFamilyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }
    clearCustomerAuthCookies(reply);
    return reply.code(200).send({ data: { loggedOut: true } });
  });

  // 7. POST /v1/auth/impersonate/exchange (30s single-use code -> readOnly: true HttpOnly JWT)
  app.post("/v1/auth/impersonate/exchange", async (req, reply) => {
    const body = ImpersonateExchangeSchema.parse(req.body);
    const raw = await redisBreaker.exec((r) =>
      r.getdel(`impersonate:code:${sha256Hex(body.code)}`)
    );
    if (!raw) {
      throw new AppError(401, "UNAUTHORIZED", "Impersonation handoff code is invalid or expired.");
    }

    const { customerId, adminId } = JSON.parse(raw) as {
      customerId: string;
      adminId: string;
    };

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer || customer.deletedAt) {
      throw new AppError(404, "NOT_FOUND", "Target customer account is unavailable.");
    }

    const { token: accessToken } = await keyring.sign(
      {
        sub: customerId,
        role: "L1_CUSTOMER",
        readOnly: true,
        impersonatedBy: adminId,
      },
      ACCESS_TTL_SECONDS
    );

    clearCustomerAuthCookies(reply);
    setCustomerAuthCookies(reply, { accessToken });

    return reply.code(200).send({
      data: {
        readOnly: true,
        customer: {
          id: customer.id,
          email: customer.email,
          name: customer.name,
        },
      },
    });
  });

  // 8. GET /v1/auth/me
  app.get(
    "/v1/auth/me",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const customer = await prisma.customer.findUnique({
        where: { id: req.customerAuth!.sub },
        select: {
          id: true,
          email: true,
          name: true,
          isGuest: true,
          deletedAt: true,
          createdAt: true,
        },
      });
      if (!customer || customer.deletedAt) {
        throw new AppError(401, "UNAUTHORIZED", "Customer account is no longer active.");
      }
      return reply.code(200).send({
        data: {
          ...customer,
          readOnly: Boolean(req.customerAuth!.readOnly),
          impersonatedBy: req.customerAuth!.impersonatedBy ?? null,
        },
      });
    }
  );

  // 9. DELETE /v1/auth/me (DPDP Self-Erasure WF-PRV-02)
  app.delete(
    "/v1/auth/me",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const customerId = req.customerAuth!.sub;
      await prisma.$transaction(async (tx) => {
        await tx.customer.update({
          where: { id: customerId },
          data: { deletedAt: new Date() },
        });
        await tx.customerAddress.deleteMany({ where: { customerId } });
        await tx.customerRefreshToken.updateMany({
          where: { customerId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });

      await redisBreaker.exec(async (r) => {
        await r.set(`blocklist:jti:${req.customerAuth!.jti}`, "1", "EX", ACCESS_TTL_SECONDS);
        await r.del(`cart:${customerId}`);
      });

      clearCustomerAuthCookies(reply);
      return reply.code(200).send({
        data: { status: "DELETION_SCHEDULED" },
      });
    }
  );

  // 10. Customer Addresses CRUD (/v1/me/addresses)
  app.get(
    "/v1/me/addresses",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const addresses = await prisma.customerAddress.findMany({
        where: { customerId: req.customerAuth!.sub },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      });
      return reply.code(200).send({ data: addresses });
    }
  );

  app.post(
    "/v1/me/addresses",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const body = CustomerAddressSchema.parse(req.body);
      const customerId = req.customerAuth!.sub;

      const created = await prisma.$transaction(async (tx) => {
        if (body.isDefault) {
          await tx.customerAddress.updateMany({
            where: { customerId, isDefault: true },
            data: { isDefault: false },
          });
        }
        return tx.customerAddress.create({
          data: {
            customerId,
            ...body,
            line2: body.line2 ?? null,
          },
        });
      });

      return reply.code(201).send({ data: created });
    }
  );

  app.delete(
    "/v1/me/addresses/:id",
    { preHandler: [authGuards.requireCustomer] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const deleted = await prisma.customerAddress.deleteMany({
        where: { id, customerId: req.customerAuth!.sub },
      });
      if (deleted.count === 0) {
        throw new AppError(404, "NOT_FOUND", "Address not found.");
      }
      return reply.code(200).send({ data: { deleted: true } });
    }
  );
}