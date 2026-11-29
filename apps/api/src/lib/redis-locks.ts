import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RedisCircuitBreaker } from "../config/redis.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ACQUIRE_LUA = fs.readFileSync(
  path.resolve(__dirname, "../lua/lock-acquire.lua"),
  "utf8"
);
const RELEASE_LUA = fs.readFileSync(
  path.resolve(__dirname, "../lua/lock-release.lua"),
  "utf8"
);

const QUOTE_RELEASE_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

export const LOCK_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const LOCK_TTL_SECONDS = 600;

export interface VariantLockItem {
  variantId: string;
  dbInventoryCount: number;
  requestedQty: number;
}

export async function acquireVariantLocks(
  redisBreaker: RedisCircuitBreaker,
  ownerId: string,
  items: VariantLockItem[],
  ttlMs = LOCK_TTL_MS
): Promise<{ acquired: boolean; conflictVariantId?: string }> {
  // Deterministic ascending sort prevents deadlock/ordering drift across buyers
  const sorted = [...items].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const keys: string[] = [];
  const args: Array<string | number> = [ownerId, Date.now(), ttlMs];

  for (const item of sorted) {
    keys.push(`lock:v:${item.variantId}`, `lock:vexp:${item.variantId}`);
    args.push(item.dbInventoryCount, item.requestedQty);
  }

  const res = (await redisBreaker.exec((r) =>
    r.eval(ACQUIRE_LUA, keys.length, ...keys, ...args)
  )) as [number, number];

  if (res[0] === 1) {
    return { acquired: true };
  }
  const conflictIndex = Math.max(0, (res[1] ?? 1) - 1);
  return {
    acquired: false,
    conflictVariantId: sorted[conflictIndex]?.variantId,
  };
}

export async function releaseVariantLocks(
  redisBreaker: RedisCircuitBreaker,
  ownerId: string,
  variantIds: string[]
): Promise<number> {
  if (variantIds.length === 0) return 0;
  const unique = [...new Set(variantIds)].sort();
  const keys: string[] = [];
  for (const id of unique) {
    keys.push(`lock:v:${id}`, `lock:vexp:${id}`);
  }
  const released = (await redisBreaker.exec((r) =>
    r.eval(RELEASE_LUA, keys.length, ...keys, ownerId)
  )) as number;
  return released;
}

export async function acquireQuoteLock(
  redisBreaker: RedisCircuitBreaker,
  quoteId: string,
  phase: "DEPOSIT" | "FINAL_BALANCE",
  ownerId: string,
  ttlSeconds = LOCK_TTL_SECONDS
): Promise<boolean> {
  const key = `lock:quote:${quoteId}:${phase}`;
  const res = await redisBreaker.exec(async (r) => {
    const existing = await r.get(key);
    if (existing === ownerId) {
      await r.expire(key, ttlSeconds);
      return "OK";
    }
    return r.set(key, ownerId, "EX", ttlSeconds, "NX");
  });
  return res === "OK";
}

export async function releaseQuoteLock(
  redisBreaker: RedisCircuitBreaker,
  quoteId: string,
  phase: "DEPOSIT" | "FINAL_BALANCE",
  ownerId: string
): Promise<number> {
  const key = `lock:quote:${quoteId}:${phase}`;
  return (await redisBreaker.exec((r) =>
    r.eval(QUOTE_RELEASE_LUA, 1, key, ownerId)
  )) as number;
}