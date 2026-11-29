import type { FastifyRequest } from "fastify";
import type { AppEnv } from "../config/env.js";
import type { RedisCircuitBreaker } from "../config/redis.js";
import { AppError } from "../lib/errors.js";
import { JwtKeyring, safeEqual, verifyCookieValue, type CraftiqueJwtClaims } from "../lib/crypto.js";

export const COOKIE_NAMES = {
  GUEST_SID: "__Host-craftique_gsid",
  CUSTOMER_ACCESS: "__Host-craftique_cus",
  CUSTOMER_REFRESH: "__Host-craftique_cus_rt",
  CUSTOMER_CSRF: "craftique_csrf",
  ADMIN_PREAUTH: "__Host-craftique_adm_pre",
  ADMIN_ACCESS: "__Host-craftique_adm",
  OAUTH_STATE: "__Host-craftique_oauth",
} as const;

export const ADMIN_IDLE_TTL_SECONDS = 900; // 15m sliding idle session

declare module "fastify" {
  interface FastifyRequest {
    customerAuth?: CraftiqueJwtClaims;
    adminAuth?: CraftiqueJwtClaims;
    guestSessionId?: string;
  }
}

export function createAuthGuards(deps: {
  env: AppEnv;
  keyring: JwtKeyring;
  redisBreaker: RedisCircuitBreaker;
}) {
  const { env, keyring, redisBreaker } = deps;

  async function resolveOptionalCustomer(req: FastifyRequest): Promise<void> {
    const rawGuest = req.cookies[COOKIE_NAMES.GUEST_SID];
    if (rawGuest) {
      const verified = verifyCookieValue(rawGuest, env.COOKIE_SIGNING_SECRET);
      if (verified) req.guestSessionId = verified;
    }

    const token = req.cookies[COOKIE_NAMES.CUSTOMER_ACCESS];
    if (!token) return;

    try {
      const claims = await keyring.verify(token);
      if (claims.role !== "L1_CUSTOMER") return;
      const isBlocked = await redisBreaker.exec((r) =>
        r.exists(`blocklist:jti:${claims.jti}`)
      );
      if (isBlocked) return;
      req.customerAuth = claims;
    } catch {
      // Invalid/expired cookie ignored in optional mode
    }
  }

  async function requireCustomer(req: FastifyRequest): Promise<void> {
    await resolveOptionalCustomer(req);
    if (!req.customerAuth) {
      throw new AppError(401, "UNAUTHORIZED", "Customer authentication required.");
    }
    if (
      req.customerAuth.readOnly &&
      req.method !== "GET" &&
      req.method !== "HEAD"
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Mutations are forbidden during read-only impersonation."
      );
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      const csrfCookie = String(req.cookies[COOKIE_NAMES.CUSTOMER_CSRF] ?? "");
      const csrfHeader = String(req.headers["x-csrf-token"] ?? "");
      if (!csrfCookie || !csrfHeader || !safeEqual(csrfCookie, csrfHeader)) {
        throw new AppError(403, "FORBIDDEN", "Invalid or missing CSRF token.");
      }
    }
  }

  async function requireAdmin(req: FastifyRequest): Promise<void> {
    if (req.surface !== "admin") {
      throw new AppError(403, "FORBIDDEN", "Admin routes require admin surface.");
    }
    const token = req.cookies[COOKIE_NAMES.ADMIN_ACCESS];
    if (!token) {
      throw new AppError(401, "UNAUTHORIZED", "Admin authentication required.");
    }

    let claims: CraftiqueJwtClaims;
    try {
      claims = await keyring.verify(token);
    } catch {
      throw new AppError(401, "UNAUTHORIZED", "Invalid or expired Admin token.");
    }
    if (claims.role !== "L2_ADMIN") {
      throw new AppError(403, "FORBIDDEN", "Admin role required.");
    }

    // Verify and slide 15m idle session in Redis (04 §6.2)
    const sessionKey = `admin:sess:${claims.jti}`;
    const exists = await redisBreaker.exec(async (r) => {
      const ok = await r.exists(sessionKey);
      if (ok) {
        await r.expire(sessionKey, ADMIN_IDLE_TTL_SECONDS);
      }
      return ok;
    });
    if (!exists) {
      throw new AppError(401, "UNAUTHORIZED", "Admin session expired or revoked.");
    }

    // L2 CSRF Defense: X-Requested-With + strict Origin check on mutations
    if (req.method !== "GET" && req.method !== "HEAD") {
      const xrw = String(req.headers["x-requested-with"] ?? "");
      const origin = String(req.headers.origin ?? "");
      if (xrw !== "XMLHttpRequest" || origin !== env.ADMIN_ORIGIN) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Admin mutation rejected: invalid Origin or missing X-Requested-With header."
        );
      }
    }

    req.adminAuth = claims;
  }

  return {
    resolveOptionalCustomer,
    requireCustomer,
    requireAdmin,
  };
}