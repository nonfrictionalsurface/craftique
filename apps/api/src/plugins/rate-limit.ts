import type { FastifyReply, FastifyRequest } from "fastify";
import type { RedisCircuitBreaker } from "../config/redis.js";
import { AppError } from "../lib/errors.js";

export interface RateLimitRule {
  prefix: string;
  limit: number;
  windowSeconds: number;
  keyFn: (req: FastifyRequest) => string;
}

/**
 * Atomic Redis fixed/sliding counter rate limiter executing inside the fail-closed circuit breaker.
 * Emits Retry-After header and 429 RATE_LIMITED on breach; fails closed with 503 if Redis is down.
 */
export function createRateLimitHook(
  redisBreaker: RedisCircuitBreaker,
  rule: RateLimitRule
) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.surface === "ssr" && req.method === "GET") {
      return;
    }
    const key = `rl:${rule.prefix}:${rule.keyFn(req)}`;
    const [count, ttl] = await redisBreaker.exec(async (redis) => {
      const current = await redis.incr(key);
      if (current === 1) {
        await redis.expire(key, rule.windowSeconds);
      }
      const remainingTtl = await redis.ttl(key);
      return [current, remainingTtl > 0 ? remainingTtl : rule.windowSeconds] as const;
    });

    if (count > rule.limit) {
      reply.header("Retry-After", String(ttl));
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests. Please wait before retrying."
      );
    }
  };
}