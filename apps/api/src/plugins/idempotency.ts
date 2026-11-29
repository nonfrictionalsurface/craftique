import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { RedisCircuitBreaker } from "../config/redis.js";
import { AppError } from "../lib/errors.js";
import { sha256Hex } from "../lib/crypto.js";

const IDEM_TTL_SECONDS = 24 * 60 * 60;
const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface CachedIdempotencyRecord {
  bodyHash: string;
  statusCode: number;
  payload: unknown;
}

declare module "fastify" {
  interface FastifyRequest {
    idempotencyMeta?: {
      redisKey: string;
      bodyHash: string;
    };
  }
}

/**
 * Idempotency-Key guard (07 §3.2):
 * - Requires UUIDv4 Idempotency-Key header
 * - Caches 2xx responses ONLY (never caches 5xx)
 * - Returns 409 IDEMPOTENCY_CONFLICT if reused with a different SHA-256 request body
 */
export function createIdempotencyPreHandler(
  redisBreaker: RedisCircuitBreaker,
  routeKey: string
) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const idemKey = String(req.headers["idempotency-key"] ?? "").trim();
    if (!UUID_V4_RE.test(idemKey)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Valid UUIDv4 Idempotency-Key header is required."
      );
    }

    const bodyHash = sha256Hex(JSON.stringify(req.body ?? null));
    const redisKey = `idem:${routeKey}:${idemKey}`;
    const existingRaw = await redisBreaker.exec((r) => r.get(redisKey));

    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as CachedIdempotencyRecord;
      if (existing.bodyHash !== bodyHash) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key was already used with a different request payload."
        );
      }
      reply.header("X-Idempotent-Replay", "true");
      return reply.code(existing.statusCode).send(existing.payload);
    }

    req.idempotencyMeta = { redisKey, bodyHash };
  };
}

export function registerIdempotencyCacheHook(
  app: FastifyInstance,
  redisBreaker: RedisCircuitBreaker
): void {
  app.addHook("onSend", async (req, reply, payload) => {
    if (
      req.idempotencyMeta &&
      reply.statusCode >= 200 &&
      reply.statusCode < 300
    ) {
      let parsedPayload: unknown = payload;
      if (typeof payload === "string") {
        try {
          parsedPayload = JSON.parse(payload);
        } catch {
          parsedPayload = payload;
        }
      }
      const record: CachedIdempotencyRecord = {
        bodyHash: req.idempotencyMeta.bodyHash,
        statusCode: reply.statusCode,
        payload: parsedPayload,
      };
      try {
        await redisBreaker.exec((r) =>
          r.set(
            req.idempotencyMeta!.redisKey,
            JSON.stringify(record),
            "EX",
            IDEM_TTL_SECONDS
          )
        );
      } catch {
        // Non-fatal if cache write fails after DB commit
      }
    }
    return payload;
  });
}