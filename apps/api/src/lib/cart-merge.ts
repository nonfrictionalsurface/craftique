import type { RedisCircuitBreaker } from "../config/redis.js";

const CART_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_QTY_PER_VARIANT = 10;

/**
 * Merges a guest Redis cart (`cart:{guestSid}`) into a registered customer's cart (`cart:{customerId}`),
 * capping each variant at MAX_QTY_PER_VARIANT and removing the guest key (WF-PRV-01).
 */
export async function mergeGuestCartToCustomer(
  redisBreaker: RedisCircuitBreaker,
  guestSessionId: string | undefined,
  customerId: string
): Promise<void> {
  if (!guestSessionId) return;
  const guestKey = `cart:${guestSessionId}`;
  const customerKey = `cart:${customerId}`;

  await redisBreaker.exec(async (redis) => {
    const guestItems = await redis.hgetall(guestKey);
    const entries = Object.entries(guestItems);
    if (entries.length === 0) return;

    const existing = await redis.hgetall(customerKey);
    const pipeline = redis.multi();
    for (const [variantId, rawQty] of entries) {
      const gQty = Number.parseInt(rawQty, 10) || 0;
      const cQty = Number.parseInt(existing[variantId] ?? "0", 10) || 0;
      const merged = Math.min(MAX_QTY_PER_VARIANT, Math.max(0, gQty + cQty));
      if (merged > 0) {
        pipeline.hset(customerKey, variantId, String(merged));
      }
    }
    pipeline.expire(customerKey, CART_TTL_SECONDS);
    pipeline.del(guestKey);
    await pipeline.exec();
  });
}