import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import * as OTPAuth from "otpauth";
import { z } from "zod";
import type { AppEnv } from "../../config/env.js";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  hashSecretArgon2,
  JwtKeyring,
  randomToken,
  sha256Hex,
  verifySecretArgon2,
} from "../../lib/crypto.js";
import {
  clearAdminPreAuthCookie,
  clearAdminSessionCookie,
  setAdminPreAuthCookie,
  setAdminSessionCookie,
} from "../../lib/cookies.js";
import { writeAuditLog } from "../../lib/audit.js";
import {
  ADMIN_IDLE_TTL_SECONDS,
  COOKIE_NAMES,
  type createAuthGuards,
} from "../../plugins/auth-context.js";
import { createRateLimitHook } from "../../plugins/rate-limit.js";

const AdminLoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    password: z.string().min(1).max(200),
  })
  .strict();

const TotpCodeSchema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/, "TOTP code must be 6 digits"),
  })
  .strict();

const EnrollBodySchema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/).optional(),
  })
  .strict();

const RecoveryCodeSchema = z
  .object({
    backupCode: z.string().trim().min(8).max(64),
  })
  .strict();

const ImpersonateCreateSchema = z
  .object({
    customerId: z.string().uuid(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

const ADMIN_ABSOLUTE_TTL_SECONDS = 4 * 60 * 60;
const LOCKOUT_WINDOW_SECONDS = 30 * 60;
const MAX_2FA_FAILURES = 3;

function generateBackupCodes(count = 10): string[] {
  // 8 random bytes = 64 bits entropy per code (> 50-bit requirement in 09 §3.1)
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const hex = crypto.randomBytes(8).toString("hex").toUpperCase();
    codes.push(`${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`);
  }
  return codes;
}

export interface AdminAuthDeps {
  env: AppEnv;
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  keyring: JwtKeyring;
  authGuards: ReturnType<typeof createAuthGuards>;
}

export function registerAdminAuthRoutes(
  app: FastifyInstance,
  deps: AdminAuthDeps
): void {
  const { env, prisma, redisBreaker, keyring, authGuards } = deps;

  function assertAdminMutationOrigin(req: FastifyRequest): void {
    if (req.surface !== "admin") {
      throw new AppError(403, "FORBIDDEN", "Admin surface required.");
    }
    const xrw = String(req.headers["x-requested-with"] ?? "");
    const origin = String(req.headers.origin ?? "");
    if (xrw !== "XMLHttpRequest" || origin !== env.ADMIN_ORIGIN) {
      throw new AppError(403, "FORBIDDEN", "Invalid Origin or missing X-Requested-With header.");
    }
  }

  async function requireAdminPreAuth(req: FastifyRequest, reply: FastifyReply) {
    assertAdminMutationOrigin(req);
    const token = req.cookies[COOKIE_NAMES.ADMIN_PREAUTH];
    if (!token) {
      throw new AppError(401, "UNAUTHORIZED", "Admin pre-authentication required.");
    }
    let claims;
    try {
      claims = await keyring.verify(token);
    } catch {
      clearAdminPreAuthCookie(reply);
      throw new AppError(401, "UNAUTHORIZED", "Pre-authentication token expired or invalid.");
    }
    if (claims.role !== "L2_PREAUTH") {
      throw new AppError(403, "FORBIDDEN", "Invalid pre-auth role.");
    }
    const admin = await prisma.admin.findUnique({ where: { id: claims.sub } });
    if (!admin) {
      clearAdminPreAuthCookie(reply);
      throw new AppError(401, "UNAUTHORIZED", "Admin account not found.");
    }

    const lockoutKey = `lockout:admin:${req.clientIp}:${admin.id}`;
    const attemptsRaw = await redisBreaker.exec((r) => r.get(lockoutKey));
    if (attemptsRaw && Number.parseInt(attemptsRaw, 10) >= MAX_2FA_FAILURES) {
      clearAdminPreAuthCookie(reply);
      throw new AppError(403, "LOCKED_OUT", "Too many failed 2FA attempts. Locked for 30 minutes.");
    }
    return { admin, lockoutKey };
  }

  async function record2FaFailure(reply: FastifyReply, lockoutKey: string): Promise<never> {
    const count = await redisBreaker.exec(async (r) => {
      const next = await r.incr(lockoutKey);
      if (next === 1) await r.expire(lockoutKey, LOCKOUT_WINDOW_SECONDS);
      return next;
    });
    if (count >= MAX_2FA_FAILURES) {
      clearAdminPreAuthCookie(reply);
      throw new AppError(403, "LOCKED_OUT", "Too many failed 2FA attempts. Locked for 30 minutes.");
    }
    throw new AppError(401, "UNAUTHORIZED", "Invalid 2FA verification code.");
  }

  async function issueAdminSession(
    req: FastifyRequest,
    reply: FastifyReply,
    admin: { id: string; email: string },
    lockoutKey: string,
    auditAction: string
  ) {
    const { token, jti } = await keyring.sign(
      { sub: admin.id, role: "L2_ADMIN" },
      ADMIN_ABSOLUTE_TTL_SECONDS
    );
    await redisBreaker.exec(async (r) => {
      await r.set(`admin:sess:${jti}`, admin.id, "EX", ADMIN_IDLE_TTL_SECONDS);
      await r.del(lockoutKey);
    });
    clearAdminPreAuthCookie(reply);
    setAdminSessionCookie(reply, token);
    await writeAuditLog(prisma, {
      adminId: admin.id,
      actorType: "L2_ADMIN",
      actorLabel: admin.email,
      action: auditAction,
      entityType: "Admin",
      entityId: admin.id,
      changesJson: { sessionJti: jti },
      ipAddress: req.clientIp,
      requestId: req.id,
    });
  }

  // 1. POST /v1/admin/login (Step 1: Global 20 req/min cap + Argon2id semaphore + dummy hash)
  app.post(
    "/v1/admin/login",
    {
      preHandler: [
        createRateLimitHook(redisBreaker, {
          prefix: "admin_login_global",
          limit: 20,
          windowSeconds: 60,
          keyFn: () => "global",
        }),
      ],
    },
    async (req, reply) => {
      assertAdminMutationOrigin(req);
      const body = AdminLoginSchema.parse(req.body);
      const admin = await prisma.admin.findUnique({ where: { email: body.email } });

      // Always runs Argon2id (dummy hash if email unknown) to neutralize timing enumeration
      const valid = await verifySecretArgon2(admin?.passwordHash, body.password);
      if (!admin || !valid) {
        throw new AppError(401, "UNAUTHORIZED", "Invalid email or password.");
      }

      const lockoutKey = `lockout:admin:${req.clientIp}:${admin.id}`;
      const attemptsRaw = await redisBreaker.exec((r) => r.get(lockoutKey));
      if (attemptsRaw && Number.parseInt(attemptsRaw, 10) >= MAX_2FA_FAILURES) {
        throw new AppError(403, "LOCKED_OUT", "Account temporarily locked due to failed 2FA attempts.");
      }

      const { token } = await keyring.sign(
        { sub: admin.id, role: "L2_PREAUTH" },
        5 * 60
      );
      setAdminPreAuthCookie(reply, token);

      return reply.code(200).send({
        data: {
          nextStep: admin.totpEnabled ? "VERIFY_TOTP" : "ENROLL_2FA",
        },
      });
    }
  );

  // 2. POST /v1/admin/2fa/enroll (Staged in Redis; permanently locked 403 once totpEnabled=true)
  app.post("/v1/admin/2fa/enroll", async (req, reply) => {
    const { admin, lockoutKey } = await requireAdminPreAuth(req, reply);
    if (admin.totpEnabled) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "2FA is already enabled. Use Railway CLI break-glass recovery to reset."
      );
    }

    const body = EnrollBodySchema.parse(req.body ?? {});
    const stageKey = `totp:enroll:${admin.id}`;

    // Stage 1: Generate and stage new secret in Redis (EX 600)
    if (!body.code) {
      const secret = new OTPAuth.Secret({ size: 20 });
      const totp = new OTPAuth.TOTP({
        issuer: "Craftique",
        label: admin.email,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret,
      });
      await redisBreaker.exec((r) => r.set(stageKey, secret.base32, "EX", 600));
      return reply.code(200).send({
        data: {
          secret: secret.base32,
          otpauthUri: totp.toString(),
          expiresInSeconds: 600,
        },
      });
    }

    // Stage 2: Confirm code -> encrypt & persist secret + 10 Argon2id backup codes
    const stagedBase32 = await redisBreaker.exec((r) => r.get(stageKey));
    if (!stagedBase32) {
      throw new AppError(400, "VALIDATION_ERROR", "No active 2FA enrollment session found. Restart enrollment.");
    }

    const totp = new OTPAuth.TOTP({
      issuer: "Craftique",
      label: admin.email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(stagedBase32),
    });
    const delta = totp.validate({ token: body.code, window: 1 });
    if (delta === null) {
      await record2FaFailure(reply, lockoutKey);
    }

    const encryptedSecret = encryptTotpSecret(stagedBase32, env.TOTP_ENCRYPTION_KEY);
    const plainBackupCodes = generateBackupCodes(10);
    const hashedCodes = await Promise.all(plainBackupCodes.map((c) => hashSecretArgon2(c)));

    await prisma.$transaction(async (tx) => {
      await tx.admin.update({
        where: { id: admin.id },
        data: { totpSecretEncrypted: encryptedSecret, totpEnabled: true },
      });
      await tx.adminBackupCode.deleteMany({ where: { adminId: admin.id } });
      await tx.adminBackupCode.createMany({
        data: hashedCodes.map((codeHash) => ({ adminId: admin.id, codeHash })),
      });
    });

    await redisBreaker.exec(async (r) => {
      await r.del(stageKey);
      await r.set(`totp:used:${admin.id}:${body.code}`, "1", "EX", 90);
    });

    await issueAdminSession(req, reply, admin, lockoutKey, "ADMIN_2FA_ENROLLED");
    return reply.code(200).send({
      data: {
        totpEnabled: true,
        backupCodes: plainBackupCodes,
      },
    });
  });

  // 3. POST /v1/admin/login/verify (Step 2 TOTP + 90s single-use replay protection)
  app.post("/v1/admin/login/verify", async (req, reply) => {
    const { admin, lockoutKey } = await requireAdminPreAuth(req, reply);
    if (!admin.totpEnabled || !admin.totpSecretEncrypted) {
      throw new AppError(400, "VALIDATION_ERROR", "2FA enrollment is required before verification.");
    }

    const body = TotpCodeSchema.parse(req.body);
    const base32 = decryptTotpSecret(admin.totpSecretEncrypted, env.TOTP_ENCRYPTION_KEY);
    const totp = new OTPAuth.TOTP({
      issuer: "Craftique",
      label: admin.email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(base32),
    });

    const delta = totp.validate({ token: body.code, window: 1 });
    if (delta === null) {
      await record2FaFailure(reply, lockoutKey);
    }

    // Single-use 90s replay guard (09 §3.2)
    const marked = await redisBreaker.exec((r) =>
      r.set(`totp:used:${admin.id}:${body.code}`, "1", "EX", 90, "NX")
    );
    if (marked !== "OK") {
      await record2FaFailure(reply, lockoutKey);
    }

    await issueAdminSession(req, reply, admin, lockoutKey, "ADMIN_LOGIN_SUCCESS");
    return reply.code(200).send({ data: { authenticated: true } });
  });

  // 4. POST /v1/admin/login/recovery (Step 2 Backup Code — shared lockout + atomic consumption)
  app.post("/v1/admin/login/recovery", async (req, reply) => {
    const { admin, lockoutKey } = await requireAdminPreAuth(req, reply);
    const body = RecoveryCodeSchema.parse(req.body);
    const normalized = body.backupCode.toUpperCase();

    const unusedCodes = await prisma.adminBackupCode.findMany({
      where: { adminId: admin.id, usedAt: null },
    });

    let matchedId: string | null = null;
    for (const row of unusedCodes) {
      if (await verifySecretArgon2(row.codeHash, normalized)) {
        matchedId = row.id;
        break;
      }
    }

    if (!matchedId) {
      await record2FaFailure(reply, lockoutKey);
    }

    // Atomic single-use update prevents concurrent backup code double-spend
    const consumed = await prisma.adminBackupCode.updateMany({
      where: { id: matchedId!, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) {
      await record2FaFailure(reply, lockoutKey);
    }

    await issueAdminSession(req, reply, admin, lockoutKey, "ADMIN_BACKUP_CODE_LOGIN");
    return reply.code(200).send({ data: { authenticated: true, recoveryUsed: true } });
  });

  // 5. POST /v1/admin/logout
  app.post(
    "/v1/admin/logout",
    { preHandler: [authGuards.requireAdmin] },
    async (req, reply) => {
      const adminId = req.adminAuth!.sub;
      await redisBreaker.exec((r) => r.del(`admin:sess:${req.adminAuth!.jti}`));
      clearAdminSessionCookie(reply);
      await writeAuditLog(prisma, {
        adminId,
        actorType: "L2_ADMIN",
        actorLabel: adminId,
        action: "ADMIN_LOGOUT",
        entityType: "Admin",
        entityId: adminId,
        changesJson: { jti: req.adminAuth!.jti },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return reply.code(200).send({ data: { loggedOut: true } });
    }
  );

  // 6. GET /v1/admin/me
  app.get(
    "/v1/admin/me",
    { preHandler: [authGuards.requireAdmin] },
    async (req, reply) => {
      const admin = await prisma.admin.findUnique({
        where: { id: req.adminAuth!.sub },
        select: { id: true, email: true, totpEnabled: true, createdAt: true },
      });
      if (!admin) throw new AppError(401, "UNAUTHORIZED", "Admin not found.");
      return reply.code(200).send({ data: admin });
    }
  );

  // 7. POST /v1/admin/impersonate (30s opaque hash-fragment handoff + SECURITY_IMPERSONATION audit)
  app.post(
    "/v1/admin/impersonate",
    { preHandler: [authGuards.requireAdmin] },
    async (req, reply) => {
      const body = ImpersonateCreateSchema.parse(req.body);
      const customer = await prisma.customer.findUnique({ where: { id: body.customerId } });
      if (!customer || customer.deletedAt) {
        throw new AppError(404, "NOT_FOUND", "Customer not found.");
      }

      const code = randomToken(32);
      await redisBreaker.exec((r) =>
        r.set(
          `impersonate:code:${sha256Hex(code)}`,
          JSON.stringify({ customerId: customer.id, adminId: req.adminAuth!.sub }),
          "EX",
          30
        )
      );

      await writeAuditLog(prisma, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "SECURITY_IMPERSONATION",
        entityType: "Customer",
        entityId: customer.id,
        changesJson: { reason: body.reason },
        ipAddress: req.clientIp,
        requestId: req.id,
      });

      return reply.code(200).send({
        data: {
          handoffUrl: `${env.STOREFRONT_ORIGIN}/impersonate#code=${code}`,
          code,
          expiresInSeconds: 30,
        },
      });
    }
  );

  // 8. POST /v1/admin/customers/:id/anonymize (Admin-initiated DPDP erasure)
  app.post(
    "/v1/admin/customers/:id/anonymize",
    { preHandler: [authGuards.requireAdmin] },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
      const customer = await prisma.customer.findUnique({ where: { id } });
      if (!customer) {
        throw new AppError(404, "NOT_FOUND", "Customer not found.");
      }

      await prisma.$transaction(async (tx) => {
        await tx.customer.update({
          where: { id },
          data: { deletedAt: new Date() },
        });
        await tx.customerAddress.deleteMany({ where: { customerId: id } });
        await tx.customerRefreshToken.updateMany({
          where: { customerId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(tx, {
          adminId: req.adminAuth!.sub,
          actorType: "L2_ADMIN",
          actorLabel: req.adminAuth!.sub,
          action: "ADMIN_FORCE_ANONYMIZE",
          entityType: "Customer",
          entityId: id,
          changesJson: { scheduledAt: new Date().toISOString() },
          ipAddress: req.clientIp,
          requestId: req.id,
        });
      });

      await redisBreaker.exec((r) => r.del(`cart:${id}`));
      return reply.code(200).send({ data: { status: "DELETION_SCHEDULED" } });
    }
  );
}