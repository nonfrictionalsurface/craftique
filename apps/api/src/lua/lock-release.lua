-- Owner-verified atomic lock release: Buyer B can NEVER release Buyer A's locks
-- KEYS: pairs of (lock:v:{variantId}, lock:vexp:{variantId})
-- ARGV[1] = ownerId

local ownerId = ARGV[1]
local itemCount = #KEYS / 2
local released = 0

for i = 1, itemCount do
  local hashKey = KEYS[(i * 2) - 1]
  local expKey = KEYS[i * 2]
  local removed = redis.call("HDEL", hashKey, ownerId)
  redis.call("ZREM", expKey, ownerId)
  released = released + removed
end

return released