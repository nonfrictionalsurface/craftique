import "dotenv/config";
import { z } from "zod";

const Secret32BytesSchema = z
  .string()
  .trim()
  .min(32, "Symmetric secret must be at least 32 characters (256-bit floor)");

const Base64PemSchema = z
  .string()
  .trim()
  .min(64)
  .transform((b64) => Buffer.from(b64, "base64").toString("utf8"))
  .refine(
    (pem) => pem.includes("-----BEGIN ") && pem.includes("-----END "),
    "Must be a valid base64-encoded PEM key"
  );

const OriginUrlSchema = z
  .string()
  .trim()
  .transform((val) => {
    const unquoted = val.replace(/^["']+|["']+$/g, "").trim().replace(/\/+$/, "");
    if (!unquoted) return unquoted;
    return /^https?:\/\//i.test(unquoted) ? unquoted : `https://${unquoted}`;
  })
  .pipe(z.string().url());

export const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().trim().min(1).default("127.0.0.1"),

  DATABASE_URL: z.string().url(),
  MIGRATION_DATABASE_URL: z.string().url().optional(),
  REDIS_URL: z.string().min(1),

  CRAFTIQUE_PROXY_SECRET: Secret32BytesSchema,
  SSR_INTERNAL_KEY: Secret32BytesSchema,
  SYSTEM_CRON_KEY: Secret32BytesSchema,
  REVALIDATE_SECRET: Secret32BytesSchema,
  COOKIE_SIGNING_SECRET: Secret32BytesSchema,
  TOTP_ENCRYPTION_KEY: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{64}$/, "TOTP_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)"),

  JWT_KEY_ID: z.string().trim().min(2).max(64),
  JWT_PRIVATE_KEY_B64: Base64PemSchema,
  JWT_PUBLIC_KEY_CURRENT_B64: Base64PemSchema,
  JWT_PUBLIC_KEY_PREVIOUS_B64: z
    .string()
    .trim()
    .optional()
    .transform((val) => {
      if (!val) return undefined;
      return Buffer.from(val, "base64").toString("utf8");
    }),

  STOREFRONT_ORIGIN: OriginUrlSchema,
  ADMIN_ORIGIN: OriginUrlSchema,
  CDN_BASE_URL: z.string().url(),
  DEFAULT_TAX_RATE: z.string().regex(/^\d{1,2}(?:\.\d{1,2})?$/).default("18.00"),
  ACTIVE_PAYMENT_GATEWAY: z.enum(["STRIPE", "RAZORPAY"]).default("STRIPE"),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`FATAL ENV BOOT VALIDATION FAILED: ${formatted}`);
  }
  return result.data;
}

let cachedEnv: AppEnv | null = null;
export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}