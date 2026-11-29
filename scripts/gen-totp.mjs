import crypto from "node:crypto";

const secret = (process.argv[2] || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
if (!secret) {
  console.error("Usage: node scripts/gen-totp.mjs <BASE32_SECRET>");
  process.exit(1);
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let bits = 0;
let value = 0;
const bytes = [];
for (const ch of secret) {
  value = (value << 5) | alphabet.indexOf(ch);
  bits += 5;
  if (bits >= 8) {
    bytes.push((value >>> (bits - 8)) & 0xff);
    bits -= 8;
  }
}

const key = Buffer.from(bytes);
const epoch = Math.floor(Date.now() / 1000);
const counter = BigInt(Math.floor(epoch / 30));
const buf = Buffer.alloc(8);
buf.writeBigUInt64BE(counter);

const hmac = crypto.createHmac("sha1", key).update(buf).digest();
const offset = hmac[hmac.length - 1] & 0x0f;
const code =
  (((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)) %
  1_000_000;

const remaining = 30 - (epoch % 30);
console.log(`TOTP Code: ${String(code).padStart(6, "0")}  (valid for ${remaining}s)`);