import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const hex32 = () => crypto.randomBytes(32).toString("hex");

const lines = [
  "NODE_ENV=development",
  "PORT=4000",
  "HOST=127.0.0.1",
  'DATABASE_URL="postgresql://craftique_app:craftique_app_dev_pass@127.0.0.1:5433/craftique?schema=public&connection_limit=7&pool_timeout=5"',
  'MIGRATION_DATABASE_URL="postgresql://craftique_migrator:craftique_migrator_dev_pass@127.0.0.1:5433/craftique?schema=public"',
  'TEST_DATABASE_URL="postgresql://craftique_app:craftique_app_dev_pass@127.0.0.1:5433/craftique_test?schema=public&connection_limit=7&pool_timeout=5"',
  'TEST_ADMIN_DATABASE_URL="postgresql://craftique_migrator:craftique_migrator_dev_pass@127.0.0.1:5433/craftique_test?schema=public"',
  'REDIS_URL="redis://:craftique_redis_dev_pass@127.0.0.1:6380/0"',
  `CRAFTIQUE_PROXY_SECRET="${hex32()}"`,
  `SSR_INTERNAL_KEY="${hex32()}"`,
  `SYSTEM_CRON_KEY="${hex32()}"`,
  `REVALIDATE_SECRET="${hex32()}"`,
  `COOKIE_SIGNING_SECRET="${hex32()}"`,
  `TOTP_ENCRYPTION_KEY="${hex32()}"`,
  'JWT_KEY_ID="crq-dev-k1"',
  `JWT_PRIVATE_KEY_B64="${Buffer.from(privateKey).toString("base64")}"`,
  `JWT_PUBLIC_KEY_CURRENT_B64="${Buffer.from(publicKey).toString("base64")}"`,
  'JWT_PUBLIC_KEY_PREVIOUS_B64=""',
  'STOREFRONT_ORIGIN="https://storefront.localhost:3000"',
  'ADMIN_ORIGIN="https://admin.localhost:3001"',
  'CDN_BASE_URL="https://cdn.craftique.com"',
  'DEFAULT_TAX_RATE="18.00"',
  'ACTIVE_PAYMENT_GATEWAY="STRIPE"',
  'SEED_ADMIN_EMAIL="owner@craftique.com"',
  'SEED_ADMIN_PASSWORD="ChangeMe_Craftique_2026!"',
];

const target = path.resolve("apps/api/.env");
fs.writeFileSync(target, lines.join("\n") + "\n", { encoding: "utf8" });
console.log("GENERATED:", target);