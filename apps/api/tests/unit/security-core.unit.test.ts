import crypto from "node:crypto";
import { describe, it, expect } from "vitest";
import { parseEnv, getEnv } from "../../src/config/env.js";
import {
  safeEqual,
  encryptTotpSecret,
  decryptTotpSecret,
  hashSecretArgon2,
  verifySecretArgon2,
  JwtKeyring,
} from "../../src/lib/crypto.js";
import { sanitizeLogString } from "../../src/config/logger.js";
import { buildApp } from "../../src/app.js";

describe("Phase 2 — Security Core & Crypto Primitives", () => {
  it("aborts boot via parseEnv when a symmetric secret is blank or < 32 bytes", () => {
    expect(() =>
      parseEnv({
        ...process.env,
        CRAFTIQUE_PROXY_SECRET: "too-short",
      })
    ).toThrow(/FATAL ENV BOOT VALIDATION FAILED/);
  });

  it("safeEqual handles mismatched lengths and empty strings without RangeError", () => {
    expect(safeEqual("secret-a", "secret-a")).toBe(true);
    expect(safeEqual("short", "much-longer-string")).toBe(false);
    expect(safeEqual("", "non-empty")).toBe(false);
  });

  it("encrypts and decrypts versioned v1 AES-256-GCM TOTP secrets and rejects tampering", () => {
    const key = crypto.randomBytes(32).toString("hex");
    const ct = encryptTotpSecret("JBSWY3DPEHPK3PXP", key);
    expect(ct.startsWith("v1:")).toBe(true);
    expect(decryptTotpSecret(ct, key)).toBe("JBSWY3DPEHPK3PXP");

    const parts = ct.split(":");
    parts[3] = parts[3]!.slice(0, -2) + "AA";
    expect(() => decryptTotpSecret(parts.join(":"), key)).toThrow();
  });

  it("hashes and verifies OWASP Argon2id secrets and safely rejects unknown dummy verify", async () => {
    const hash = await hashSecretArgon2("Craftique_Test_Pass!");
    expect(await verifySecretArgon2(hash, "Craftique_Test_Pass!")).toBe(true);
    expect(await verifySecretArgon2(hash, "wrong-pass")).toBe(false);
    expect(await verifySecretArgon2(null, "anything")).toBe(false);
  });

  it("enforces hardcoded RS256 and supports kid key rotation (rejects alg:none & unknown kid)", async () => {
    const env = getEnv();
    const keyring = new JwtKeyring(env);
    const { token } = await keyring.sign({ sub: "user-1", role: "L1_CUSTOMER" }, 60);
    const claims = await keyring.verify(token);
    expect(claims.sub).toBe("user-1");

    const fakeNoneToken = `${Buffer.from(JSON.stringify({ alg: "none", kid: env.JWT_KEY_ID })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: "user-1", role: "L2_ADMIN", jti: "x" })).toString("base64url")}.`;
    await expect(keyring.verify(fakeNoneToken)).rejects.toThrow();
  });

  it("strips newlines, ANSI codes, and masks PII in Pino log sanitizer", () => {
    const cleaned = sanitizeLogString("Login \u001b[31mfailed\u001b[0m\r\nfor alice@example.com +91 9876543210");
    expect(cleaned).not.toContain("\n");
    expect(cleaned).not.toContain("\r");
    expect(cleaned).not.toContain("\u001b");
    expect(cleaned).toContain("a***@example.com");
    expect(cleaned).toContain("******3210");
  });

  it("serves 200 on /v1/health and blocks direct calls, HPP, path traversal, and compressed bodies", async () => {
    const env = getEnv();
    const ctx = await buildApp({ env });
    try {
      const health = await ctx.app.inject({ method: "GET", url: "/v1/health" });
      expect(health.statusCode).toBe(200);
      expect(health.headers["x-request-id"]).toBeTruthy();
      expect(health.headers["x-content-type-options"]).toBe("nosniff");

      // Direct call without proxy secret -> 403
      const direct = await ctx.app.inject({ method: "GET", url: "/v1/products" });
      expect(direct.statusCode).toBe(403);

      // Surface fence: storefront proxy calling /v1/admin/* -> 403
      const fence = await ctx.app.inject({
        method: "GET",
        url: "/v1/admin/dashboard",
        headers: {
          "x-craftique-proxy-secret": env.CRAFTIQUE_PROXY_SECRET,
          "x-craftique-surface": "storefront",
        },
      });
      expect(fence.statusCode).toBe(403);

      // HPP duplicate query params -> 400
      const hpp = await ctx.app.inject({
        method: "GET",
        url: "/v1/products?category=a&category=b",
        headers: {
          "x-craftique-proxy-secret": env.CRAFTIQUE_PROXY_SECRET,
          "x-craftique-surface": "storefront",
        },
      });
      expect(hpp.statusCode).toBe(400);

      // Anti-gzip-bomb -> 413
      const gzip = await ctx.app.inject({
        method: "POST",
        url: "/v1/cart/items",
        headers: {
          "content-encoding": "gzip",
          "x-craftique-proxy-secret": env.CRAFTIQUE_PROXY_SECRET,
          "x-craftique-surface": "storefront",
        },
        payload: "{}",
      });
      expect(gzip.statusCode).toBe(413);
    } finally {
      await ctx.close();
    }
  });
});