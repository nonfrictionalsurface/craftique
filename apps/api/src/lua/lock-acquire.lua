-- Atomic multi-variant reservation with small-batch math and all-or-nothing rollback (09 §7.2)
-- KEYS: pairs of (lock:v:{variantId}, lock:vexp:{variantId}) for i = 1..N
-- ARGV[1] = ownerId, ARGV[2] = nowMs, ARGV[3] = ttlMs
-- ARGV[3 + 2*i - 1] = dbInventoryCount, ARGV[3 + 2*i] = requestedQty

local ownerId = ARGV[1]
local nowMs = tonumber(ARGV[2])
local ttlMs = tonumber(ARGV[3])
local itemCount = #KEYS / 2

-- Pass 1: Prune expired entries and validate ALL variants before mutating ANY key
for i = 1, itemCount do
  local hashKey = KEYS[(i * 2) - 1]
  local expKey = KEYS[i * 2]
  local dbStock = tonumber(ARGV[3 + (i * 2) - 1])
  local reqQty = tonumber(ARGV[3 + (i * 2)])

  local expired = redis.call("ZRANGEBYSCORE", expKey, "-inf", nowMs)
  for _, expOwner in ipairs(expired) do
    redis.call("HDEL", hashKey, expOwner)
    redis.call("ZREM", expKey, expOwner)
  end

  local entries = redis.call("HGETALL", hashKey)
  local activeOthers = 0
  for j = 1, #entries, 2 do
    if entries[j] ~= ownerId then
      activeOthers = activeOthers + (tonumber(entries[j + 1]) or 0)
    end
  end

  if (activeOthers + reqQty) > dbStock then
    return { 0, i }
  end
end

-- Pass 2: All variants verified -> acquire all locks atomically
local expireAt = nowMs + ttlMs
local keyTtlMs = ttlMs + 60000
for i = 1, itemCount do
  local hashKey = KEYS[(i * 2) - 1]
  local expKey = KEYS[i * 2]
  local reqQty = tonumber(ARGV[3 + (i * 2)])
  redis.call("HSET", hashKey, ownerId, tostring(reqQty))
  redis.call("ZADD", expKey, expireAt, ownerId)
  redis.call("PEXPIRE", hashKey, keyTtlMs)
  redis.call("PEXPIRE", expKey, keyTtlMs)
end

return { 1, 0 }