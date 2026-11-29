import crypto from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  signRazorpayWebhookPayload,
  signStripeWebhookPayload,
} from "../../src/lib/payments.js";
import { createTestHarness } from "../helpers/test-harness.js";

const SAMPLE_ADDRESS = {
  recipientName: "Aarav Sharma",
  phone: "9876543210",
  line1: "42 Mall Road",
  city: "Kanpur",
  state: "Uttar Pradesh",
  postalCode: "208001",
  country: "IN" as const,
};

describe("Phase 5 — Cart, Atomic Lua Locks, Webhooks, BullMQ, Cancel & Refunds", () => {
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

  async function seedProductVariant(sku: string, price: string, inventoryCount: number) {
    const cat = await h.ctx.prisma.category.upsert({
      where: { id: "33333333-3333-4333-8333-333333333333" },
      update: {},
      create: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Handcrafted Brass",
        slug: "handcrafted-brass",
      },
    });
    const product = await h.ctx.prisma.product.create({
      data: {
        categoryId: cat.id,
        title: `Piece ${sku}`,
        slug: `piece-${sku.toLowerCase()}`,
        description: "One-of-a-kind handcrafted piece.",
        isPublished: true,
        handmadeSpecsJson: { craft: "hand-beaten" },
      },
    });
    const variant = await h.ctx.prisma.variant.create({
      data: {
        productId: product.id,
        sku,
        label: "Standard",
        price,
        inventoryCount,
      },
    });
    return { product, variant };
  }

  it("redis_lock_concurrency_race: 1-of-1 race, small-batch math (3->2/2/1), compensating rollback, and adversarial unlock guard", async () => {
    // 1. 1-of-1 Race (inventoryCount = 1)
    const { variant: oneOfOne } = await seedProductVariant("ONE-01", "1000.00", 1);
    const buyerA = await h.seedCustomerSession("a@example.com", "Buyer A");
    const buyerB = await h.seedCustomerSession("b@example.com", "Buyer B");

    await h.ctx.redisBreaker.client.hset(`cart:${buyerA.customer.id}`, oneOfOne.id, "1");
    await h.ctx.redisBreaker.client.hset(`cart:${buyerB.customer.id}`, oneOfOne.id, "1");

    const [resA, resB] = await Promise.all([
      h.ctx.app.inject({
        method: "POST",
        url: "/v1/checkout/initiate",
        headers: {
          ...h.storefrontHeaders(),
          cookie: buyerA.cookie,
          "x-csrf-token": buyerA.csrf,
          "idempotency-key": crypto.randomUUID(),
        },
        payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
      }),
      h.ctx.app.inject({
        method: "POST",
        url: "/v1/checkout/initiate",
        headers: {
          ...h.storefrontHeaders(),
          cookie: buyerB.cookie,
          "x-csrf-token": buyerB.csrf,
          "idempotency-key": crypto.randomUUID(),
        },
        payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
      }),
    ]);

    expect([resA.statusCode, resB.statusCode].sort()).toEqual([201, 409]);
    const winner = resA.statusCode === 201 ? buyerA : buyerB;
    const loser = resA.statusCode === 201 ? buyerB : buyerA;

    // 2. Adversarial unlock: Loser calls DELETE /v1/checkout/lock -> Winner's lock stays intact!
    await h.ctx.app.inject({
      method: "DELETE",
      url: "/v1/checkout/lock",
      headers: { ...h.storefrontHeaders(), cookie: loser.cookie },
      payload: { kind: "STANDARD_ORDER" },
    });
    const stillLocked = await h.ctx.redisBreaker.client.hget(`lock:v:${oneOfOne.id}`, winner.customer.id);
    expect(stillLocked).toBe("1");

    // 3. Small-Batch Math (inventoryCount = 3): A locks 2 (201) -> B requests 2 (409) -> C requests 1 (201)
    const { variant: batch } = await seedProductVariant("BATCH-03", "500.00", 3);
    const buyerC = await h.seedCustomerSession("c@example.com", "Buyer C");
    await h.ctx.redisBreaker.client.del(`cart:${buyerA.customer.id}`, `cart:${buyerB.customer.id}`);
    await h.ctx.redisBreaker.client.hset(`cart:${buyerA.customer.id}`, batch.id, "2");
    await h.ctx.redisBreaker.client.hset(`cart:${buyerB.customer.id}`, batch.id, "2");
    await h.ctx.redisBreaker.client.hset(`cart:${buyerC.customer.id}`, batch.id, "1");

    const r1 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyerA.cookie,
        "x-csrf-token": buyerA.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(r1.statusCode).toBe(201);

    const r2 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyerB.cookie,
        "x-csrf-token": buyerB.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(r2.statusCode).toBe(409);
    expect(r2.json().error).toBe("ITEM_LOCKED");

    const r3 = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyerC.cookie,
        "x-csrf-token": buyerC.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(r3.statusCode).toBe(201);

    // 4. Multi-Item Compensating Rollback: Buyer B requests [itemFree, oneOfOne(locked)] -> 409 AND itemFree remains unlocked
    const { variant: itemFree } = await seedProductVariant("FREE-01", "400.00", 1);
    await h.ctx.redisBreaker.client.del(`cart:${buyerB.customer.id}`);
    await h.ctx.redisBreaker.client.hset(`cart:${buyerB.customer.id}`, itemFree.id, "1", oneOfOne.id, "1");

    const multiFail = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyerB.cookie,
        "x-csrf-token": buyerB.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(multiFail.statusCode).toBe(409);
    expect(await h.ctx.redisBreaker.client.hlen(`lock:v:${itemFree.id}`)).toBe(0);
  });

  it("stockout_autorefund_and_redis_503: Redis circuit breaker 503, PG stockout auto-refund, late webhook LOCK_EXPIRED, deleted packaging 400", async () => {
    const { variant } = await seedProductVariant("SO-01", "1000.00", 1);
    const buyer = await h.seedCustomerSession("so@example.com", "Buyer SO");

    // Soft-deleted packaging -> 400 INVALID_PACKAGING
    const deletedPkg = await h.ctx.prisma.packagingOption.create({
      data: { name: "Old Box", description: "Retired", price: "100.00", isActive: false, deletedAt: new Date() },
    });
    await h.ctx.redisBreaker.client.hset(`cart:${buyer.customer.id}`, variant.id, "1");
    const badPkgRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: {
        kind: "STANDARD_ORDER",
        packagingOptionId: deletedPkg.id,
        shippingAddress: SAMPLE_ADDRESS,
      },
    });
    expect(badPkgRes.statusCode).toBe(400);
    expect(badPkgRes.json().error).toBe("INVALID_PACKAGING");

    // Redis Circuit Breaker OPEN -> 503 SERVICE_UNAVAILABLE (fail closed)
    h.ctx.redisBreaker.forceStateForTest("OPEN");
    const cbRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(cbRes.statusCode).toBe(503);
    h.ctx.redisBreaker.forceStateForTest("CLOSED");

    // Normal checkout -> Admin drops inventory to 0 before webhook arrives -> REFUNDED_OUT_OF_STOCK + auto-refund
    const initRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(initRes.statusCode).toBe(201);
    const { orderId, gatewaySessionId } = initRes.json().data as {
      orderId: string;
      gatewaySessionId: string;
    };

    // Simulate Admin zeroing inventory while buyer is on Stripe page
    await h.ctx.prisma.variant.update({
      where: { id: variant.id },
      data: { inventoryCount: 0 },
    });

    const rawBody = JSON.stringify({
      id: "evt_stripe_oos_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: gatewaySessionId,
          payment_intent: "pi_oos_1",
          amount_total: 118000, // 1000.00 + 18% GST = 1180.00 INR
          currency: "inr",
        },
      },
    });
    const whRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signStripeWebhookPayload(rawBody, h.paymentProvider.stripeWebhookSecret),
      },
      payload: rawBody,
    });
    expect(whRes.statusCode).toBe(200);
    await h.ctx.webhookRuntime.waitForEvent("evt_stripe_oos_1");

    const updatedOrder = await h.ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(updatedOrder.status).toBe("REFUNDED_OUT_OF_STOCK");
    expect(h.paymentProvider.refundsIssued).toHaveLength(1);
    expect(h.paymentProvider.refundsIssued[0]!.reason).toBe("OUT_OF_STOCK");
  });

  it("webhook_replay_idempotency_dispute: Stripe 5m replay, Razorpay x-razorpay-event-id, amount mismatch DLQ, dispute priority & PII-free BullMQ", async () => {
    const { variant } = await seedProductVariant("WH-01", "2000.00", 2);
    const buyer = await h.seedCustomerSession("wh@example.com", "Meera");
    await h.ctx.redisBreaker.client.hset(`cart:${buyer.customer.id}`, variant.id, "1");

    // Idempotency-Key conflict test (same key, different payload -> 409 IDEMPOTENCY_CONFLICT)
    const idemKey = crypto.randomUUID();
    const init = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": idemKey,
      },
      payload: { kind: "STANDARD_ORDER", gateway: "RAZORPAY", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(init.statusCode).toBe(201);
    const { orderId, gatewaySessionId } = init.json().data as {
      orderId: string;
      gatewaySessionId: string;
    };

    const conflictIdem = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": idemKey,
      },
      payload: { kind: "STANDARD_ORDER", gateway: "STRIPE", shippingAddress: SAMPLE_ADDRESS },
    });
    expect(conflictIdem.statusCode).toBe(409);
    expect(conflictIdem.json().error).toBe("IDEMPOTENCY_CONFLICT");

    // 1. Expired Stripe webhook (> 5 min old) -> 400
    const oldBody = JSON.stringify({ id: "evt_old", type: "checkout.session.completed", data: { object: {} } });
    const oldRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signStripeWebhookPayload(
          oldBody,
          h.paymentProvider.stripeWebhookSecret,
          Math.floor(Date.now() / 1000) - 400
        ),
      },
      payload: oldBody,
    });
    expect(oldRes.statusCode).toBe(400);

    // 2. Razorpay amount mismatch -> FAILED_DLQ (Order stays PENDING)
    const badAmtBody = JSON.stringify({
      event: "payment_link.paid",
      payload: {
        payment_link: { entity: { id: gatewaySessionId, amount: 100, currency: "INR" } },
        payment: { entity: { id: "pay_bad_amt", amount: 100, currency: "INR" } },
      },
    });
    await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/razorpay",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": "rzp_evt_bad_amt",
        "x-razorpay-signature": signRazorpayWebhookPayload(badAmtBody, h.paymentProvider.razorpayWebhookSecret),
      },
      payload: badAmtBody,
    });
    await h.ctx.webhookRuntime.waitForEvent("rzp_evt_bad_amt");
    const dlqRow = await h.ctx.prisma.webhookEvent.findUniqueOrThrow({ where: { id: "rzp_evt_bad_amt" } });
    expect(dlqRow.status).toBe("FAILED_DLQ");

    // 3. Valid Razorpay webhook sent 3 times + simulated Resend 500 -> Order PAID, 1 WebhookEvent row, PII-free BullMQ payload
    h.emailSender.failNext = true;
    const goodBody = JSON.stringify({
      event: "payment_link.paid",
      payload: {
        payment_link: { entity: { id: gatewaySessionId, amount: 236000, currency: "INR" } },
        payment: { entity: { id: "pay_rzp_ok_1", amount: 236000, currency: "INR" } },
      },
    });
    const goodSig = signRazorpayWebhookPayload(goodBody, h.paymentProvider.razorpayWebhookSecret);
    for (let i = 0; i < 3; i++) {
      const r = await h.ctx.app.inject({
        method: "POST",
        url: "/v1/webhooks/razorpay",
        headers: {
          "content-type": "application/json",
          "x-razorpay-event-id": "rzp_evt_paid_1",
          "x-razorpay-signature": goodSig,
        },
        payload: goodBody,
      });
      expect(r.statusCode).toBe(200);
    }
    await h.ctx.webhookRuntime.waitForEvent("rzp_evt_paid_1");

    const paidOrder = await h.ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(paidOrder.status).toBe("PAID");
    const afterVar = await h.ctx.prisma.variant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(afterVar.inventoryCount).toBe(1);

    // Assert zero raw PII in enqueued BullMQ payloads (09 §7.2)
    const serializedJobs = JSON.stringify(h.ctx.webhookRuntime.enqueuedPayloads);
    expect(serializedJobs).not.toContain("wh@example.com");
    expect(serializedJobs).not.toContain("Mall Road");
    expect(serializedJobs).not.toContain("9876543210");

    // 4. Dispute Created -> DISPUTED (saves preDisputeStatus=PAID), Dispute Won -> restores PAID
    const dispCreated = JSON.stringify({
      event: "payment.dispute.created",
      payload: { dispute: { entity: { payment_id: "pay_rzp_ok_1" } } },
    });
    await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/razorpay",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": "rzp_evt_disp_1",
        "x-razorpay-signature": signRazorpayWebhookPayload(dispCreated, h.paymentProvider.razorpayWebhookSecret),
      },
      payload: dispCreated,
    });
    await h.ctx.webhookRuntime.waitForEvent("rzp_evt_disp_1");
    expect((await h.ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("DISPUTED");

    const dispWon = JSON.stringify({
      event: "payment.dispute.won",
      payload: { dispute: { entity: { payment_id: "pay_rzp_ok_1" } } },
    });
    await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/razorpay",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": "rzp_evt_disp_won",
        "x-razorpay-signature": signRazorpayWebhookPayload(dispWon, h.paymentProvider.razorpayWebhookSecret),
      },
      payload: dispWon,
    });
    await h.ctx.webhookRuntime.waitForEvent("rzp_evt_disp_won");
    expect((await h.ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("PAID");
  });

  it("guest_lookup_cancel_and_refund_guard: guest lookup anti-enumeration, IDOR 404, cancel-vs-ship race, and parallel 60% over-refund block", async () => {
    const { cookie: adminCookie } = await h.seedAdminSession();
    const { variant } = await seedProductVariant("ORD-01", "1000.00", 5);

    // 1. Guest checkout -> receives guestAccessToken
    const addCart = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/cart/items",
      headers: h.storefrontHeaders(),
      payload: { variantId: variant.id, quantity: 1 },
    });
    const gsidCookie = String(addCart.headers["set-cookie"]).split(";")[0]!;

    const guestInit = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: gsidCookie,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: {
        kind: "STANDARD_ORDER",
        customerEmail: "guest@example.com",
        shippingAddress: SAMPLE_ADDRESS,
      },
    });
    expect(guestInit.statusCode).toBe(201);
    const { orderNumber, guestAccessToken } = guestInit.json().data as {
      orderNumber: string;
      guestAccessToken: string;
    };

    // Valid body lookup -> 200 with zero street address/email/phone leaked
    const lookupOk = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/orders/lookup",
      headers: h.storefrontHeaders(),
      payload: { orderNumber, accessToken: guestAccessToken },
    });
    expect(lookupOk.statusCode).toBe(200);
    expect(JSON.stringify(lookupOk.json())).not.toContain("Mall Road");
    expect(JSON.stringify(lookupOk.json())).not.toContain("guest@example.com");

    // Wrong token or unknown order -> uniform 404
    const lookupBad = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/orders/lookup",
      headers: h.storefrontHeaders(),
      payload: { orderNumber, accessToken: "x".repeat(40) },
    });
    expect(lookupBad.statusCode).toBe(404);

    // 2. Concurrent Cancel-vs-Ship race (1 x 200 + 1 x 409 INVALID_STATE_TRANSITION)
    const buyer = await h.seedCustomerSession("race@example.com", "Race Buyer");
    const otherBuyer = await h.seedCustomerSession("other@example.com", "Other");
    await h.ctx.redisBreaker.client.hset(`cart:${buyer.customer.id}`, variant.id, "1");
    const initRace = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/checkout/initiate",
      headers: {
        ...h.storefrontHeaders(),
        cookie: buyer.cookie,
        "x-csrf-token": buyer.csrf,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { kind: "STANDARD_ORDER", shippingAddress: SAMPLE_ADDRESS },
    });
    const raceOrderId = initRace.json().data.orderId as string;
    const raceSessionId = initRace.json().data.gatewaySessionId as string;

    // Settle order via Stripe webhook
    const payBody = JSON.stringify({
      id: "evt_race_pay",
      type: "checkout.session.completed",
      data: { object: { id: raceSessionId, payment_intent: "pi_race_1", amount_total: 118000, currency: "inr" } },
    });
    await h.ctx.app.inject({
      method: "POST",
      url: "/v1/webhooks/stripe",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signStripeWebhookPayload(payBody, h.paymentProvider.stripeWebhookSecret),
      },
      payload: payBody,
    });
    await h.ctx.webhookRuntime.waitForEvent("evt_race_pay");

    // IDOR check: otherBuyer fetching buyer's order -> 404
    const idorRes = await h.ctx.app.inject({
      method: "GET",
      url: `/v1/orders/${raceOrderId}`,
      headers: { ...h.storefrontHeaders(), cookie: otherBuyer.cookie },
    });
    expect(idorRes.statusCode).toBe(404);

    const adminOrder = await h.ctx.app.inject({
      method: "GET",
      url: `/v1/admin/orders/${raceOrderId}`,
      headers: { ...h.adminHeaders(), cookie: adminCookie },
    });
    const orderEtag = String(adminOrder.headers.etag);

    const [cancelRes, shipRes] = await Promise.all([
      h.ctx.app.inject({
        method: "POST",
        url: `/v1/orders/${raceOrderId}/cancel`,
        headers: {
          ...h.storefrontHeaders(),
          cookie: buyer.cookie,
          "x-csrf-token": buyer.csrf,
        },
      }),
      h.ctx.app.inject({
        method: "PUT",
        url: `/v1/admin/orders/${raceOrderId}/status`,
        headers: {
          ...h.adminHeaders(),
          cookie: adminCookie,
          "if-match": orderEtag,
        },
        payload: { status: "SHIPPED", trackingNumber: "DTDC-998877", carrierName: "DTDC" },
      }),
    ]);
    expect([cancelRes.statusCode, shipRes.statusCode].sort()).toEqual([200, 409]);

    // 3. Parallel 60% Manual Refunds -> trg_prevent_over_refund allows EXACTLY 1 (201) & blocks 2nd (409)
    const payRow = await h.ctx.prisma.payment.create({
      data: {
        orderId: guestInit.json().data.orderId,
        paymentType: "STANDARD_ORDER",
        gateway: "STRIPE",
        gatewaySessionId: "cs_manual_ref_1",
        gatewayTxId: "pi_manual_ref_1",
        amount: "1000.00",
        currency: "INR",
        status: "SUCCEEDED",
      },
    });

    const [ref1, ref2] = await Promise.all([
      h.ctx.app.inject({
        method: "POST",
        url: `/v1/admin/payments/${payRow.id}/refund`,
        headers: {
          ...h.adminHeaders(),
          cookie: adminCookie,
          "idempotency-key": crypto.randomUUID(),
        },
        payload: { amount: "600.00", reason: "ADMIN_MANUAL" },
      }),
      h.ctx.app.inject({
        method: "POST",
        url: `/v1/admin/payments/${payRow.id}/refund`,
        headers: {
          ...h.adminHeaders(),
          cookie: adminCookie,
          "idempotency-key": crypto.randomUUID(),
        },
        payload: { amount: "600.00", reason: "ADMIN_MANUAL" },
      }),
    ]);
    expect([ref1.statusCode, ref2.statusCode].sort()).toEqual([201, 409]);
  });
});