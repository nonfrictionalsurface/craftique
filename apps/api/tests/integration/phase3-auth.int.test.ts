import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import * as OTPAuth from "otpauth";
import { hashSecretArgon2, signCookieValue } from "../../src/lib/crypto.js";
import { COOKIE_NAMES } from "../../src/plugins/auth-context.js";
import { runAdminRecover } from "../../src/cli/admin-recover.js";
import { runAdminUpdateEmail } from "../../src/cli/admin-update-email.js";
import {
  cookieHeader,
  createTestHarness,
  extractCookies,
} from "../helpers/test-harness.js";

describe("Phase 3 — Auth, 2FA, Impersonation, Cart Merge, DPDP & CLI Break-Glass", () => {
  let h: Awaited<ReturnType<typeof createTestHarness>>;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  afterAll(async () => {
    await h.destroy();
  });

  beforeEach(async () => {
    await h.resetState();
  });

  it("god_mode_2fa_atomic_lockout + CLI break-glass recovery", async () => {
    const passHash = await hashSecretArgon2("StrongAdminPass_2026!");
    const admin = await h.ctx.prisma.admin.create({
      data: { email: "owner@craftique.com", passwordHash: passHash, totpEnabled: false },
    });

    // Step 1: Login -> ENROLL_2FA + __Host- preauth cookie
    const loginRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/login",
      headers: h.adminHeaders(),
      payload: { email: "owner@craftique.com", password: "StrongAdminPass_2026!" },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().data.nextStep).toBe("ENROLL_2FA");
    const preCookies = extractCookies(loginRes.headers);
    expect(preCookies[COOKIE_NAMES.ADMIN_PREAUTH]).toBeTruthy();

    // Verify no Domain= attribute on Set-Cookie
    const rawSetCookie = String(loginRes.headers["set-cookie"]);
    expect(rawSetCookie).not.toMatch(/Domain=/i);
    expect(rawSetCookie).toMatch(/SameSite=Strict/i);

    // Enroll Stage 1: Get staged TOTP secret
    const initEnroll = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/2fa/enroll",
      headers: { ...h.adminHeaders(), cookie: cookieHeader(preCookies) },
      payload: {},
    });
    expect(initEnroll.statusCode).toBe(200);
    const base32 = initEnroll.json().data.secret as string;

    const totp = new OTPAuth.TOTP({
      issuer: "Craftique",
      label: admin.email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(base32),
    });
    const code1 = totp.generate();

    // Enroll Stage 2: Confirm -> activates 2FA & returns 10 backup codes
    const confirmEnroll = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/2fa/enroll",
      headers: { ...h.adminHeaders(), cookie: cookieHeader(preCookies) },
      payload: { code: code1 },
    });
    expect(confirmEnroll.statusCode).toBe(200);
    const backupCodes = confirmEnroll.json().data.backupCodes as string[];
    expect(backupCodes).toHaveLength(10);
    const admCookies = extractCookies(confirmEnroll.headers);
    expect(admCookies[COOKIE_NAMES.ADMIN_ACCESS]).toBeTruthy();

    // Verify GET /v1/admin/me works
    const meRes = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/admin/me",
      headers: { ...h.adminHeaders(), cookie: cookieHeader(admCookies) },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.totpEnabled).toBe(true);

    // Re-login to test permanent 403 on /2fa/enroll + 90s TOTP replay + 3-strike lockout
    const login2 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/login",
      headers: h.adminHeaders("203.0.113.55"),
      payload: { email: "owner@craftique.com", password: "StrongAdminPass_2026!" },
    });
    expect(login2.json().data.nextStep).toBe("VERIFY_TOTP");
    const pre2 = extractCookies(login2.headers);

    // Enroll is permanently locked once totpEnabled === true
    const lockedEnroll = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/2fa/enroll",
      headers: { ...h.adminHeaders("203.0.113.55"), cookie: cookieHeader(pre2) },
      payload: {},
    });
    expect(lockedEnroll.statusCode).toBe(403);

    // Replaying the already-used TOTP code fails (attempt 1), then 2 wrong codes -> 403 LOCKED_OUT on 3rd
    const replayRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/login/verify",
      headers: { ...h.adminHeaders("203.0.113.55"), cookie: cookieHeader(pre2) },
      payload: { code: code1 },
    });
    expect(replayRes.statusCode).toBe(401);

    const fail2 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/login/verify",
      headers: { ...h.adminHeaders("203.0.113.55"), cookie: cookieHeader(pre2) },
      payload: { code: "000000" },
    });
    expect(fail2.statusCode).toBe(401);

    const fail3 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/login/recovery",
      headers: { ...h.adminHeaders("203.0.113.55"), cookie: cookieHeader(pre2) },
      payload: { backupCode: "WRONG-CODE-0000" },
    });
    expect(fail3.statusCode).toBe(403);
    expect(fail3.json().error).toBe("LOCKED_OUT");

    // Backup code single-use atomic consumption from fresh IP
    const login3 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/login",
      headers: h.adminHeaders("203.0.113.77"),
      payload: { email: "owner@craftique.com", password: "StrongAdminPass_2026!" },
    });
    const pre3 = extractCookies(login3.headers);

    const [recA, recB] = await Promise.all([
      h.ctx.app.inject({
        method: "POST",
        url: "/v1/admin/login/recovery",
        headers: { ...h.adminHeaders("203.0.113.77"), cookie: cookieHeader(pre3) },
        payload: { backupCode: backupCodes[0]! },
      }),
      h.ctx.app.inject({
        method: "POST",
        url: "/v1/admin/login/recovery",
        headers: { ...h.adminHeaders("203.0.113.77"), cookie: cookieHeader(pre3) },
        payload: { backupCode: backupCodes[0]! },
      }),
    ]);
    const recStatuses = [recA.statusCode, recB.statusCode].sort();
    expect(recStatuses).toEqual([200, 401]);

    // CLI break-glass scripts: recover + update-email + verify CLI_OPERATOR AuditLog & session wipe
    const recoverOut = await runAdminRecover(
      { prisma: h.ctx.prisma, redis: h.ctx.redisBreaker.client },
      "owner@craftique.com"
    );
    expect(recoverOut.sessionsRevoked).toBeGreaterThanOrEqual(1);

    const emailOut = await runAdminUpdateEmail(
      { prisma: h.ctx.prisma, redis: h.ctx.redisBreaker.client },
      "owner@craftique.com",
      "founder@craftique.com"
    );
    expect(emailOut.newEmail).toBe("founder@craftique.com");

    // Previous admin session must now be rejected (401)
    const afterWipe = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/admin/me",
      headers: { ...h.adminHeaders(), cookie: cookieHeader(admCookies) },
    });
    expect(afterWipe.statusCode).toBe(401);

    const cliAudits = await h.ctx.prisma.auditLog.findMany({
      where: { actorType: "CLI_OPERATOR" },
    });
    expect(cliAudits).toHaveLength(2);
  });

  it("guest_order_claiming_and_cart_merge + refresh family reuse revocation + DPDP self-erasure", async () => {
    // Seed guest customer + guest Redis cart
    const guest = await h.ctx.prisma.customer.create({
      data: { email: "buyer@example.com", isGuest: true },
    });
    const guestSid = "guest-session-123";
    await h.ctx.redisBreaker.client.hset(`cart:${guestSid}`, "variant-1", "8");
    await h.ctx.redisBreaker.client.hset(`cart:${guest.id}`, "variant-1", "5");

    // Request Magic Link -> uniform 200
    const reqRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/magic-link",
      headers: h.storefrontHeaders(),
      payload: { email: "buyer@example.com", name: "Aarav" },
    });
    expect(reqRes.statusCode).toBe(200);
    expect(h.emailSender.sent).toHaveLength(1);
    const rawToken = h.emailSender.sent[0]!.meta!.rawToken!;

    // Verify Magic Link with signed __Host-craftique_gsid cookie -> claims account & merges cart (capped at 10)
    const signedGsid = signCookieValue(guestSid, h.env.COOKIE_SIGNING_SECRET);
    const verifyRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/magic-link/verify",
      headers: {
        ...h.storefrontHeaders(),
        cookie: `${COOKIE_NAMES.GUEST_SID}=${signedGsid}`,
      },
      payload: { token: rawToken },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.customer.isGuest).toBe(false);

    const mergedQty = await h.ctx.redisBreaker.client.hget(`cart:${guest.id}`, "variant-1");
    expect(mergedQty).toBe("10");
    expect(await h.ctx.redisBreaker.client.exists(`cart:${guestSid}`)).toBe(0);

    // Replaying Magic Link fails (GETDEL single-use)
    const replayMagic = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/magic-link/verify",
      headers: h.storefrontHeaders(),
      payload: { token: rawToken },
    });
    expect(replayMagic.statusCode).toBe(401);

    const cusCookies1 = extractCookies(verifyRes.headers);

    // L1 CSRF protection: POST address without X-CSRF-Token -> 403; with token -> 201
    const noCsrf = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/me/addresses",
      headers: { ...h.storefrontHeaders(), cookie: cookieHeader(cusCookies1) },
      payload: {
        label: "Home",
        recipientName: "Aarav",
        phone: "9876543210",
        line1: "12 Civil Lines",
        city: "Kanpur",
        state: "UP",
        postalCode: "208001",
        country: "IN",
        isDefault: true,
      },
    });
    expect(noCsrf.statusCode).toBe(403);

    const withCsrf = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/me/addresses",
      headers: {
        ...h.storefrontHeaders(),
        cookie: cookieHeader(cusCookies1),
        "x-csrf-token": cusCookies1[COOKIE_NAMES.CUSTOMER_CSRF]!,
      },
      payload: {
        label: "Home",
        recipientName: "Aarav",
        phone: "9876543210",
        line1: "12 Civil Lines",
        city: "Kanpur",
        state: "UP",
        postalCode: "208001",
        country: "IN",
        isDefault: true,
      },
    });
    expect(withCsrf.statusCode).toBe(201);

    // Refresh token rotation + reuse-detection family revocation
    const ref1 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { ...h.storefrontHeaders(), cookie: cookieHeader(cusCookies1) },
    });
    expect(ref1.statusCode).toBe(200);
    const cusCookies2 = extractCookies(ref1.headers);

    // Reusing OLD refresh token revokes the entire family (including cusCookies2!)
    const reuse = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { ...h.storefrontHeaders(), cookie: cookieHeader(cusCookies1) },
    });
    expect(reuse.statusCode).toBe(401);

    const afterReuse = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { ...h.storefrontHeaders(), cookie: cookieHeader(cusCookies2) },
    });
    expect(afterReuse.statusCode).toBe(401);

    // DPDP Self-Erasure (DELETE /v1/auth/me) hard-deletes CustomerAddress & wipes cart
    const delMe = await h.ctx.app.inject({
      method: "DELETE",
      url: "/v1/auth/me",
      headers: {
        ...h.storefrontHeaders(),
        cookie: cookieHeader(cusCookies2),
        "x-csrf-token": cusCookies2[COOKIE_NAMES.CUSTOMER_CSRF]!,
      },
    });
    expect(delMe.statusCode).toBe(200);
    expect(await h.ctx.prisma.customerAddress.count({ where: { customerId: guest.id } })).toBe(0);
    expect(await h.ctx.redisBreaker.client.exists(`cart:${guest.id}`)).toBe(0);

    // Grace-window anti-enumeration: POST /magic-link returns 200, /verify returns 409 ACCOUNT_DELETION_PENDING
    await h.ctx.redisBreaker.client.flushdb();
    const graceReq = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/magic-link",
      headers: h.storefrontHeaders("203.0.113.99"),
      payload: { email: "buyer@example.com" },
    });
    expect(graceReq.statusCode).toBe(200);
    const graceToken = h.emailSender.sent[h.emailSender.sent.length - 1]!.meta!.rawToken!;

    const graceVerify = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/magic-link/verify",
      headers: h.storefrontHeaders("203.0.113.99"),
      payload: { token: graceToken },
    });
    expect(graceVerify.statusCode).toBe(409);
    expect(graceVerify.json().error).toBe("ACCOUNT_DELETION_PENDING");
  });

  it("impersonation_readonly_audit blocks mutations and audits SECURITY_IMPERSONATION", async () => {
    const admin = await h.ctx.prisma.admin.create({
      data: { email: "owner@craftique.com", passwordHash: "unused", totpEnabled: true },
    });
    const customer = await h.ctx.prisma.customer.create({
      data: { email: "target@example.com", name: "Meera", isGuest: false },
    });

    // Seed active L2 admin session directly (domain fixture pattern from 10 §2.2)
    const { token: admJwt, jti } = await h.ctx.keyring.sign(
      { sub: admin.id, role: "L2_ADMIN" },
      3600
    );
    await h.ctx.redisBreaker.client.set(`admin:sess:${jti}`, admin.id, "EX", 900);

    const impRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/impersonate",
      headers: {
        ...h.adminHeaders(),
        cookie: `${COOKIE_NAMES.ADMIN_ACCESS}=${admJwt}`,
      },
      payload: { customerId: customer.id, reason: "Investigating checkout inquiry #42" },
    });
    expect(impRes.statusCode).toBe(200);
    const { handoffUrl, code } = impRes.json().data as { handoffUrl: string; code: string };
    expect(handoffUrl).toContain("#code=");

    // Verify SECURITY_IMPERSONATION AuditLog written
    const audit = await h.ctx.prisma.auditLog.findFirst({
      where: { action: "SECURITY_IMPERSONATION", entityId: customer.id },
    });
    expect(audit).toBeTruthy();

    // Exchange opaque code -> readOnly: true HttpOnly JWT (single-use)
    const exch = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/impersonate/exchange",
      headers: h.storefrontHeaders(),
      payload: { code },
    });
    expect(exch.statusCode).toBe(200);
    const impCookies = extractCookies(exch.headers);

    // Replay of opaque code fails (401)
    const replayExch = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/auth/impersonate/exchange",
      headers: h.storefrontHeaders(),
      payload: { code },
    });
    expect(replayExch.statusCode).toBe(401);

    // Read GET /v1/auth/me succeeds with readOnly: true
    const me = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/auth/me",
      headers: { ...h.storefrontHeaders(), cookie: cookieHeader(impCookies) },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.readOnly).toBe(true);

    // Any mutation (DELETE /v1/auth/me) is strictly forbidden (403)
    const blockedMut = await h.ctx.app.inject({
      method: "DELETE",
      url: "/v1/auth/me",
      headers: { ...h.storefrontHeaders(), cookie: cookieHeader(impCookies) },
    });
    expect(blockedMut.statusCode).toBe(403);
  });
});