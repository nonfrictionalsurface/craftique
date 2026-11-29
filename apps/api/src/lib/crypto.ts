import crypto from "node:crypto";
import argon2 from "argon2";
import {
  SignJWT,
  jwtVerify,
  importPKCS8,
  importSPKI,
  decodeProtectedHeader,
  type KeyLike,
} from "jose";
import type { AppEnv } from "../config/env.js";

/**
 * Constant-time equality safe against unequal lengths (normalizes via SHA-256 -> 32 bytes).
 */
export function safeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function signCookieValue(value: string, secret: string): string {
  const sig = crypto
    .createHmac("sha256", secret)
    .update(value, "utf8")
    .digest("base64url");
  return `${value}.${sig}`;
}

export function verifyCookieValue(signed: string, secret: string): string | null {
  const idx = signed.lastIndexOf(".");
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  const providedSig = signed.slice(idx + 1);
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(value, "utf8")
    .digest("base64url");
  return safeEqual(providedSig, expectedSig) ? value : null;
}

// ============================================================================
// OWASP Argon2id Floor (m=19456, t=2, p=1) + Concurrency Semaphore (max=4)
// ============================================================================

const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export class AsyncSemaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrency: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  getActiveCount(): number {
    return this.active;
  }
}

export const argon2Semaphore = new AsyncSemaphore(4);

let dummyArgon2HashPromise: Promise<string> | null = null;
function getDummyArgon2Hash(): Promise<string> {
  if (!dummyArgon2HashPromise) {
    dummyArgon2HashPromise = argon2.hash(
      "craftique-anti-enumeration-dummy-password-v1",
      ARGON2_OPTIONS
    );
  }
  return dummyArgon2HashPromise;
}

export async function hashSecretArgon2(plain: string): Promise<string> {
  return argon2Semaphore.run(() => argon2.hash(plain, ARGON2_OPTIONS));
}

export async function verifySecretArgon2(
  hash: string | null | undefined,
  plain: string
): Promise<boolean> {
  return argon2Semaphore.run(async () => {
    const targetHash = hash || (await getDummyArgon2Hash());
    try {
      const matched = await argon2.verify(targetHash, plain);
      return Boolean(hash) && matched;
    } catch {
      return false;
    }
  });
}

// ============================================================================
// Versioned AES-256-GCM TOTP Secret Encryption (v1:{iv}:{authTag}:{ciphertext})
// ============================================================================

export function encryptTotpSecret(plainSecret: string, hexKey: string): string {
  const key = Buffer.from(hexKey, "hex");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plainSecret, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${authTag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptTotpSecret(encoded: string, hexKey: string): string {
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Unsupported TOTP ciphertext version");
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = Buffer.from(hexKey, "hex");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64!, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagB64!, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctB64!, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

// ============================================================================
// Hardcoded RS256 JWT Keyring with Zero-Downtime `kid` Rotation
// ============================================================================

export interface CraftiqueJwtClaims {
  sub: string;
  role: "L1_CUSTOMER" | "L2_ADMIN" | "L2_PREAUTH";
  jti: string;
  readOnly?: boolean;
  impersonatedBy?: string;
}

export class JwtKeyring {
  private readonly privateKeyPromise: Promise<KeyLike>;
  private readonly publicKeys = new Map<string, Promise<KeyLike>>();

  constructor(private readonly env: AppEnv) {
    this.privateKeyPromise = importPKCS8(env.JWT_PRIVATE_KEY_B64, "RS256");
    this.publicKeys.set(
      env.JWT_KEY_ID,
      importSPKI(env.JWT_PUBLIC_KEY_CURRENT_B64, "RS256")
    );
    if (env.JWT_PUBLIC_KEY_PREVIOUS_B64) {
      this.publicKeys.set(
        "previous",
        importSPKI(env.JWT_PUBLIC_KEY_PREVIOUS_B64, "RS256")
      );
    }
  }

  async sign(
    claims: Omit<CraftiqueJwtClaims, "jti"> & { jti?: string },
    ttlSeconds: number
  ): Promise<{ token: string; jti: string }> {
    const jti = claims.jti ?? crypto.randomUUID();
    const privateKey = await this.privateKeyPromise;
    const token = await new SignJWT({
      role: claims.role,
      ...(claims.readOnly !== undefined ? { readOnly: claims.readOnly } : {}),
      ...(claims.impersonatedBy ? { impersonatedBy: claims.impersonatedBy } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid: this.env.JWT_KEY_ID })
      .setSubject(claims.sub)
      .setJti(jti)
      .setIssuer("craftique-api")
      .setIssuedAt()
      .setExpirationTime(`${ttlSeconds}s`)
      .sign(privateKey);
    return { token, jti };
  }

  async verify(token: string): Promise<CraftiqueJwtClaims> {
    const header = decodeProtectedHeader(token);
    if (header.alg !== "RS256") {
      throw new Error("Disallowed JWT algorithm");
    }
    const candidates: Array<Promise<KeyLike>> = [];
    if (header.kid && this.publicKeys.has(header.kid)) {
      candidates.push(this.publicKeys.get(header.kid)!);
    } else if (!header.kid) {
      throw new Error("Missing JWT kid header");
    } else if (this.publicKeys.has("previous")) {
      candidates.push(this.publicKeys.get("previous")!);
    }

    if (candidates.length === 0) {
      throw new Error("Unknown JWT kid");
    }

    for (const keyPromise of candidates) {
      try {
        const key = await keyPromise;
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["RS256"],
          issuer: "craftique-api",
        });
        if (!payload.sub || !payload.jti || typeof payload.role !== "string") {
          throw new Error("Malformed JWT claims");
        }
        return {
          sub: payload.sub,
          jti: payload.jti,
          role: payload.role as CraftiqueJwtClaims["role"],
          ...(payload.readOnly === true ? { readOnly: true } : {}),
          ...(typeof payload.impersonatedBy === "string"
            ? { impersonatedBy: payload.impersonatedBy }
            : {}),
        };
      } catch {
        // Try next candidate key if available
      }
    }
    throw new Error("JWT signature verification failed");
  }
}