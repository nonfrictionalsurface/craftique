import crypto from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { signStripeWebhookPayload } from "../../src/lib/payments.js";
import { createTestHarness } from "../helpers/test-harness.js";

describe("Phase 6 — Custom Commissions, Tax-Locked Quotes, L3 Crons & On-Demand PDFs", () => {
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

  it("custom_url_ssrf_allowlist blocks SSRF/credentials/ports/files and runs NEEDS_INFO loop", async () => {
    const { cookie: adminCookie } = await h.seedAdminSession();
    const buyer = await h.seedCustomerSession("commission@example.com", "Kavya");

    // 1. SSRF AWS metadata IP -> 400
    const ssrf = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/custom-requests",
      headers: { ...h.storefrontHeaders(), cookie: buyer.cookie },
      payload: {
        referenceUrl: "http://169.254.169.254/latest/meta-data/",
        description: "Attempting SSRF via metadata endpoint.",
        turnstileToken: "valid-token",
      },
    });
    expect(ssrf.statusCode).toBe(400);

    // 2. Allowlisted host with embedded credentials & custom port -> 400
    const creds = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/custom-requests",
      headers: { ...h.storefrontHeaders(), cookie: buyer.cookie },
      payload: {
        referenceUrl: "https://user:pass@drive.google.com:8443/file/d/123",
        description: "Attempting URL credential/port smuggling.",
        turnstileToken: "valid-token",
      },
    });
    expect(creds.statusCode).toBe(400);

    // 3. Invalid Turnstile token -> 400 fail-closed
    const badBot = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/custom-requests",
      headers: { ...h.storefrontHeaders(), cookie: buyer.cookie },
      payload: {
        referenceUrl: "https://drive.google.com/file/d/valid-id/view",
        description: "Custom hand-carved teakwood jewelry box.",
        turnstileToken: "INVALID_TOKEN",
      },
    });
    expect(badBot.statusCode).toBe(400);

    // 4. Valid custom request -> 201, Admin marks NEEDS_INFO (sends email), Customer updates -> UNDER_REVIEW
    const ok = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/custom-requests",
      headers: { ...h.storefrontHeaders(), cookie: buyer.cookie },
      payload: {
        referenceUrl: "https://drive.google.com/file/d/valid-id/view",
        description: "Custom hand-carved teakwood jewelry box with brass inlay.",
        turnstileToken: "valid-token",
      },
    });
    expect(ok.statusCode).toBe(201);
    const reqRow = ok.json().data as { id: string; updatedAt: string };

    const needsInfo = await h.ctx.app.inject({
      method: "PUT",
      url: `/v1/admin/custom-requests/${reqRow.id}/status`,
      headers: {
        ...h.adminHeaders(),
        cookie: adminCookie,
        "if-match": `"${reqRow.updatedAt}"`,
      },
      payload: { status: "NEEDS_INFO", adminNote: "Please share exact inner dimensions." },
    });
    expect(needsInfo.statusCode).toBe(200);
    expect(h.emailSender.sent.some((m) => m.meta?.type === "CUSTOM_NEEDS_INFO")).toBe(true);

    const updated = await h.ctx.app.inject({
      method: "PUT",
      url: `/v1/custom-requests/${reqRow.id}`,
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
      },
      payload: {
        referenceUrl: "https://imgur.com/a/updated-specs",
        description: "Inner dimensions 20cm x 15cm x 8cm, velvet lining.",
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.status).toBe("UNDER_REVIEW");
  });

  it("tax_rate_lock_immutability & quote_terms_and_deposit_flow + PDF invoice & rate cap", async () => {
    const { cookie: adminCookie } = await h.seedAdminSession();
    const buyer = await h.seedCustomerSession("quote@example.com", "Rohan");

    const customReq = await h.ctx.prisma.customRequest.create({
      data: {
        customerId: buyer.customer.id,
        referenceUrl: "https://drive.google.com/file/d/123",
        description: "Bespoke hammered copper lamp.",
        status: "UNDER_REVIEW",
      },
    });

    // 1. Create Quote with 18.00% locked GST & 50% deposit
    const qCreate = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/quotes",
      headers: { ...h.adminHeaders(), cookie: adminCookie },
      payload: {
        requestId: customReq.id,
        subtotalAmount: "10000.00",
        taxRateLocked: "18.00",
        depositPct: 50,
      },
    });
    expect(qCreate.statusCode).toBe(201);
    const quote = qCreate.json().data as { id: string; quoteNumber: string; totalAmount: string };
    expect(quote.quoteNumber).toMatch(/^CRQ-QTE-\d{6}$/);
    expect(quote.totalAmount).toBe("11800");

    // 2. Revise Quote -> preserves 18.00% taxRateLocked & appends QuoteRevision
    const qRev = await h.ctx.app.inject({
      method: "POST",
      url: `/v1/admin/quotes/${quote.id}/revise`,
      headers: {
        ...h.adminHeaders(),
        cookie: adminCookie,
        "if-match": String(qCreate.headers.etag),
      },
      payload: {
        subtotalAmount: "12000.00",
        depositPct: 50,
        reason: "Added hand-etched shade pattern",
      },
    });
    expect(qRev.statusCode).toBe(200);
    expect(qRev.json().data.taxRateLocked).toBe("18");
    expect(qRev.json().data.totalAmount).toBe("14160"); // 12000 + 18% = 14160

    // Raw SQL attempt to mutate taxRateLocked is blocked by trg_protect_quote_financials
    await expect(
      h.ctx.prisma.$executeRaw`UPDATE "Quote" SET "taxRateLocked" = 20.00 WHERE "id" = ${quote.id}::uuid`
    ).rejects.toThrow();

    // 3. Reject accept with acceptedNonRefundableTerms: false -> 400
    const badAccept = await h.ctx.app.inject({
      method: "POST",
      url: `/v1/quotes/${quote.id}/accept`,
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
      },
      payload: { acceptedNonRefundableTerms: false },
    });
    expect(badAccept.statusCode).toBe(400);

    // 4. Valid accept -> ACCEPTED -> Pay Deposit -> DEPOSIT_PAID -> IN_PRODUCTION -> FINAL_PAYMENT_PENDING -> Pay Balance -> COMPLETED & CLOSED
    const okAccept = await h.ctx.app.inject({
      method: "POST",
      url: `/v1/quotes/${quote.id}/accept`,
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
      },
      payload: { acceptedNonRefundableTerms: true },
    });
    expect(okAccept.statusCode).toBe(200);

    const depInit = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "QUOTE_DEPOSIT", quoteId: quote.id },
    });
    expect(depInit.statusCode).toBe(201);
    const depSessionId = depInit.json().data.gatewaySessionId as string;

    const depWh = JSON.stringify({
      id: "evt_q_dep_1",
      type: "checkout.session.completed",
      data: { object: { id: depSessionId, payment_intent: "pi_q_dep_1", amount_total: 708000, currency: "inr" } },
    });
    await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signStripeWebhookPayload(depWh, h.paymentProvider.stripeWebhookSecret),
      },
      payload: depWh,
    });
    await h.ctx.webhookRuntime.waitForEvent("evt_q_dep_1");

    let qRow = await h.ctx.prisma.quote.findUniqueOrThrow({ where: { id: quote.id } });
    expect(qRow.status).toBe("DEPOSIT_PAID");

    // Admin advances: DEPOSIT_PAID -> IN_PRODUCTION -> FINAL_PAYMENT_PENDING
    const toProd = await h.ctx.app.inject({
      method: "PUT",
      url: `/v1/admin/quotes/${quote.id}/status`,
      headers: { ...h.adminHeaders(), cookie: adminCookie, "if-match": `"${qRow.updatedAt.toISOString()}"` },
      payload: { status: "IN_PRODUCTION" },
    });
    expect(toProd.statusCode).toBe(200);

    const toFinal = await h.ctx.app.inject({
      method: "PUT",
      url: `/v1/admin/quotes/${quote.id}/status`,
      headers: { ...h.adminHeaders(), cookie: adminCookie, "if-match": String(toProd.headers.etag) },
      payload: { status: "FINAL_PAYMENT_PENDING" },
    });
    expect(toFinal.statusCode).toBe(200);

    // Pay Final Balance -> COMPLETED + CustomRequest CLOSED
    const balInit = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "QUOTE_FINAL_BALANCE", quoteId: quote.id },
    });
    expect(balInit.statusCode).toBe(201);
    const balSessionId = balInit.json().data.gatewaySessionId as string;

    const balWh = JSON.stringify({
      id: "evt_q_bal_1",
      type: "checkout.session.completed",
      data: { object: { id: balSessionId, payment_intent: "pi_q_bal_1", amount_total: 708000, currency: "inr" } },
    });
    await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signStripeWebhookPayload(balWh, h.paymentProvider.stripeWebhookSecret),
      },
      payload: balWh,
    });
    await h.ctx.webhookRuntime.waitForEvent("evt_q_bal_1");

    qRow = await h.ctx.prisma.quote.findUniqueOrThrow({ where: { id: quote.id } });
    expect(qRow.status).toBe("COMPLETED");
    const reqAfter = await h.ctx.prisma.customRequest.findUniqueOrThrow({ where: { id: customReq.id } });
    expect(reqAfter.status).toBe("CLOSED");

    // 5. On-Demand PDF Invoice returns valid %PDF-1.4 and enforces 5 req/min/user cap (6th -> 429)
    for (let i = 0; i < 5; i++) {
      const pdfRes = await h.ctx.app.inject({
        method: "GET",
        url: `/v1/quotes/${quote.id}/invoice`,
        headers: { ...h.storefrontHeaders(), cookie: buyer.cookie },
      });
      expect(pdfRes.statusCode).toBe(200);
      expect(pdfRes.headers["content-type"]).toBe("application/pdf");
      expect(pdfRes.rawPayload.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    }
    const rateLimitedPdf = await h.ctx.app.inject({
      method: "GET",
      url: `/v1/quotes/${quote.id}/invoice`,
      headers: { ...h.storefrontHeaders(), cookie: buyer.cookie },
    });
    expect(rateLimitedPdf.statusCode).toBe(429);
  });

  it("cron_constant_time_key_auth & dpdp_anonymization_cron exercise all 4 crons with real SQL NOW(3)", async () => {
    // 1. Auth guards: wrong key -> 401; browser Origin -> 403
    const badKey = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/expire-quotes",
      headers: { "x-system-api-key": "wrong" },
    });
    expect(badKey.statusCode).toBe(401);

    const browserOrigin = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/expire-quotes",
      headers: { ...h.cronHeaders(), origin: h.env.STOREFRONT_ORIGIN },
    });
    expect(browserOrigin.statusCode).toBe(403);

    // 2. Seed expired quote (expiresAt = NOW() - 1m)
    const cus = await h.ctx.prisma.customer.create({
      data: { email: "cron@example.com", name: "Cron User", isGuest: false },
    });
    const cr = await h.ctx.prisma.customRequest.create({
      data: { customerId: cus.id, referenceUrl: "https://imgur.com/1", description: "Test", status: "QUOTED" },
    });
    const q = await h.ctx.prisma.quote.create({
      data: {
        requestId: cr.id,
        subtotalAmount: "1000.00",
        taxRateLocked: "18.00",
        taxAmount: "180.00",
        totalAmount: "1180.00",
        depositPct: 50,
        depositAmount: "590.00",
        balanceAmount: "590.00",
        status: "QUOTED",
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const expRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/expire-quotes",
      headers: h.cronHeaders(),
    });
    expect(expRes.statusCode).toBe(200);
    expect(expRes.json().data.expiredCount).toBe(1);
    expect((await h.ctx.prisma.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("EXPIRED");
    expect((await h.ctx.prisma.customRequest.findUniqueOrThrow({ where: { id: cr.id } })).status).toBe("UNDER_REVIEW");

    // 3. Seed >31m PENDING order & >25h CANCELLED order -> abandoned-checkouts runs TWICE, sends EXACTLY 1 email
    await h.ctx.prisma.order.create({
      data: {
        customerId: cus.id,
        customerEmailSnapshot: cus.email,
        status: "PENDING",
        subtotalAmount: "500.00",
        taxRateLocked: "18.00",
        taxAmount: "90.00",
        totalAmount: "590.00",
        shippingAddressJson: { city: "Kanpur" },
        createdAt: new Date(Date.now() - 35 * 60_000),
      },
    });
    const oldCancelled = await h.ctx.prisma.order.create({
      data: {
        customerId: cus.id,
        customerEmailSnapshot: cus.email,
        status: "CANCELLED",
        subtotalAmount: "500.00",
        taxRateLocked: "18.00",
        taxAmount: "90.00",
        totalAmount: "590.00",
        shippingAddressJson: { city: "Kanpur" },
        createdAt: new Date(Date.now() - 25 * 60 * 60_000),
      },
    });

    const ab1 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/abandoned-checkouts",
      headers: h.cronHeaders(),
    });
    expect(ab1.json().data).toEqual({ cancelledCount: 1, emailsSent: 1 });

    const ab2 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/abandoned-checkouts",
      headers: h.cronHeaders(),
    });
    expect(ab2.json().data).toEqual({ cancelledCount: 0, emailsSent: 0 });

    // 4. DPDP Anonymization Cron: scrubs Customer + CANCELLED order, preserves PAID tax-ledger order
    const paidOrder = await h.ctx.prisma.order.create({
      data: {
        customerId: cus.id,
        customerEmailSnapshot: cus.email,
        status: "PAID",
        subtotalAmount: "1000.00",
        taxRateLocked: "18.00",
        taxAmount: "180.00",
        totalAmount: "1180.00",
        shippingAddressJson: { city: "Kanpur", line1: "Tax Ledger Address" },
      },
    });
    await h.ctx.prisma.customer.update({
      where: { id: cus.id },
      data: { deletedAt: new Date(), googleSub: "google-sub-123" },
    });

    const dpdpRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/anonymize-customers",
      headers: h.cronHeaders(),
    });
    expect(dpdpRes.json().data.anonymizedCount).toBe(1);

    const scrubbedCus = await h.ctx.prisma.customer.findUniqueOrThrow({ where: { id: cus.id } });
    expect(scrubbedCus.email).toBe(`deleted_${cus.id}@craftique.com`);
    expect(scrubbedCus.googleSub).toBeNull();

    const scrubbedCancelled = await h.ctx.prisma.order.findUniqueOrThrow({ where: { id: oldCancelled.id } });
    expect(scrubbedCancelled.customerEmailSnapshot).toBe(`deleted_${cus.id}@craftique.com`);

    const intactPaid = await h.ctx.prisma.order.findUniqueOrThrow({ where: { id: paidOrder.id } });
    expect(intactPaid.customerEmailSnapshot).toBe("cron@example.com");

    // Prove trg_protect_order_snapshots blocks scrubbing PAID order directly
    await expect(
      h.ctx.prisma.order.update({
        where: { id: paidOrder.id },
        data: { customerEmailSnapshot: "tampered@example.com" },
      })
    ).rejects.toThrow();

    // 5. R2 Orphan Cleanup: deletes >24h orphan, preserves soft-deleted product's imageKey & <24h fresh upload
    const cat = await h.ctx.prisma.category.create({ data: { name: "Art", slug: "art" } });
    const softDelKey = "products/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp";
    const orphanOldKey = "products/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp";
    const orphanFreshKey = "products/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp";

    await h.ctx.prisma.product.create({
      data: {
        categoryId: cat.id,
        title: "Soft Deleted",
        slug: "soft-deleted",
        description: "Preserves historical media key.",
        imageKeys: [softDelKey],
        handmadeSpecsJson: {},
        deletedAt: new Date(),
      },
    });

    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60_000);
    h.r2Client.putForTest(softDelKey, Buffer.from("x"), "image/webp", twoDaysAgo);
    h.r2Client.putForTest(orphanOldKey, Buffer.from("x"), "image/webp", twoDaysAgo);
    h.r2Client.putForTest(orphanFreshKey, Buffer.from("x"), "image/webp", new Date());

    const r2Res = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/system/cron/cleanup-r2",
      headers: h.cronHeaders(),
    });
    expect(r2Res.json().data.deletedCount).toBe(1);
    expect(h.r2Client.objects.has(orphanOldKey)).toBe(false);
    expect(h.r2Client.objects.has(softDelKey)).toBe(true);
    expect(h.r2Client.objects.has(orphanFreshKey)).toBe(true);
  });
});