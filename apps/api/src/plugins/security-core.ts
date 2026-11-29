import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppEnv } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import { safeEqual } from "../lib/crypto.js";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SurfaceType = "storefront" | "admin" | "ssr" | "cron" | "webhook" | "public";

declare module "fastify" {
  interface FastifyRequest {
    clientIp: string;
    surface: SurfaceType;
  }
}

function getJsonDepth(value: unknown, current = 0, limit = 10): number {
  if (current > limit) return current;
  if (Array.isArray(value)) {
    let max = current + 1;
    for (const item of value) {
      max = Math.max(max, getJsonDepth(item, current + 1, limit));
      if (max > limit) return max;
    }
    return max;
  }
  if (value && typeof value === "object") {
    let max = current + 1;
    for (const v of Object.values(value)) {
      max = Math.max(max, getJsonDepth(v, current + 1, limit));
      if (max > limit) return max;
    }
    return max;
  }
  return current;
}

function hasDuplicateQueryParams(rawUrl: string): boolean {
  const qIndex = rawUrl.indexOf("?");
  if (qIndex === -1) return false;
  const query = rawUrl.slice(qIndex + 1);
  const seen = new Set<string>();
  for (const part of query.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const key = decodeURIComponent(rawKey).trim();
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

export function registerSecurityCore(app: FastifyInstance, env: AppEnv): void {
  // 1. Global HTTP Security Headers + X-Request-Id propagation
  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("X-Request-Id", req.id);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none';");
    if (env.NODE_ENV === "production") {
      reply.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    }
    if (!reply.getHeader("Cache-Control")) {
      reply.header("Cache-Control", "private, no-store, max-age=0");
    }
    return payload;
  });

  // 2. Proxy Auth, Surface Fencing, Anti-Gzip-Bomb, HPP, & Trusted Request-ID
  app.addHook("onRequest", async (req: FastifyRequest) => {
    const urlPath = req.url.split("?")[0] ?? "/";

    // Path traversal defense at API boundary too
    if (urlPath.includes("..") || urlPath.includes("\\") || /%2e/i.test(req.url)) {
      throw new AppError(400, "VALIDATION_ERROR", "Malformed request path.");
    }

    // Reject HTTP Parameter Pollution (duplicate query keys)
    if (hasDuplicateQueryParams(req.url)) {
      throw new AppError(400, "VALIDATION_ERROR", "Duplicate query parameters are forbidden.");
    }

    // Anti-decompression-bomb: block compressed client bodies on non-webhook routes
    const isWebhook = urlPath.startsWith("/v1/webhooks/");
    const contentEncoding = req.headers["content-encoding"];
    if (!isWebhook && contentEncoding && contentEncoding !== "identity") {
      throw new AppError(413, "PAYLOAD_TOO_LARGE", "Compressed request bodies are not accepted.");
    }

    // Public unauthenticated health probe
    if (urlPath === "/v1/health") {
      req.surface = "public";
      req.clientIp = req.ip;
      return;
    }

    // Direct payment gateway webhooks (verified by HMAC/IP inside webhook routes)
    if (isWebhook) {
      req.surface = "webhook";
      req.clientIp = req.ip;
      return;
    }

    // Private L3A Cron endpoints (constant-time X-System-API-Key, zero browser Origin)
    if (urlPath.startsWith("/v1/system/")) {
      if (req.headers.origin) {
        throw new AppError(403, "FORBIDDEN", "Browser origins are forbidden on system routes.");
      }
      const key = String(req.headers["x-system-api-key"] ?? "");
      if (!key || !safeEqual(key, env.SYSTEM_CRON_KEY)) {
        throw new AppError(401, "UNAUTHORIZED", "Invalid system API key.");
      }
      req.surface = "cron";
      req.clientIp = req.ip;
      return;
    }

    // Storefront SSR read-only public GETs via X-SSR-Internal-Key
    const ssrKey = req.headers["x-ssr-internal-key"];
    if (typeof ssrKey === "string" && ssrKey.length > 0) {
      if (req.method !== "GET" || urlPath.startsWith("/v1/admin/")) {
        throw new AppError(403, "FORBIDDEN", "SSR key is permitted on public GET routes only.");
      }
      if (!safeEqual(ssrKey, env.SSR_INTERNAL_KEY)) {
        throw new AppError(403, "FORBIDDEN", "Invalid SSR internal key.");
      }
      req.surface = "ssr";
      req.clientIp = req.ip;
      return;
    }

    // All other /v1/* traffic MUST arrive via same-origin Next.js proxy
    const proxySecret = String(req.headers["x-craftique-proxy-secret"] ?? "");
    if (!proxySecret || !safeEqual(proxySecret, env.CRAFTIQUE_PROXY_SECRET)) {
      throw new AppError(403, "FORBIDDEN", "Direct API access is forbidden; use same-origin proxy.");
    }

    const surfaceHeader = String(req.headers["x-craftique-surface"] ?? "");
    if (surfaceHeader !== "storefront" && surfaceHeader !== "admin") {
      throw new AppError(403, "FORBIDDEN", "Invalid proxy surface declaration.");
    }

    // Surface fencing: Storefront proxy can NEVER reach /v1/admin/*
    if (surfaceHeader === "storefront" && urlPath.startsWith("/v1/admin/")) {
      throw new AppError(403, "FORBIDDEN", "Admin routes are inaccessible from storefront surface.");
    }

    req.surface = surfaceHeader;
    const verifiedClientIp = String(req.headers["x-craftique-client-ip"] ?? "").trim();
    req.clientIp = verifiedClientIp || req.ip;

    // Accept proxy X-Request-Id only if strict UUIDv4; otherwise mint fresh UUID
    const incomingRid = String(req.headers["x-request-id"] ?? "");
    if (UUID_V4_RE.test(incomingRid)) {
      req.id = incomingRid;
    } else {
      req.id = crypto.randomUUID();
    }
  });

  // 3. Pre-validation JSON nesting depth guard (10 standard / 20 webhooks)
  app.addHook("preValidation", async (req) => {
    if (req.body && typeof req.body === "object") {
      const isWebhook = (req.url.split("?")[0] ?? "").startsWith("/v1/webhooks/");
      const maxDepth = isWebhook ? 20 : 10;
      if (getJsonDepth(req.body, 0, maxDepth) > maxDepth) {
        throw new AppError(400, "VALIDATION_ERROR", `JSON payload exceeds maximum nesting depth of ${maxDepth}.`);
      }
    }
  });
}