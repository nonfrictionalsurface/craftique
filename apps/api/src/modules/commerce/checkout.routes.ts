import { z } from "zod";
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  CheckoutInitiateSchema,
  CheckoutLockReleaseSchema,
  computeOrderFinancials,
} from "@craftique/shared";
import type { AppEnv } from "../../config/env.js";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import { randomToken, safeEqual, sha256Hex } from "../../lib/crypto.js";
import type { PaymentProvider } from "../../lib/payments.js";
import {
  acquireQuoteLock,
  acquireVariantLocks,
  LOCK_TTL_SECONDS,
  releaseQuoteLock,
  releaseVariantLocks,
} from "../../lib/redis-locks.js";
import { COOKIE_NAMES, type createAuthGuards } from "../../plugins/auth-context.js";
import { createIdempotencyPreHandler } from "../../plugins/idempotency.js";
import { createRateLimitHook } from "../../plugins/rate-limit.js";

const GUEST_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export interface CheckoutRoutesDeps {
  env: AppEnv;
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  authGuards: ReturnType<typeof createAuthGuards>;
  paymentProvider: PaymentProvider;
}

export function registerCheckoutRoutes(
  app: FastifyInstance,
  deps: CheckoutRoutesDeps
): void {
  const { env, prisma, redisBreaker, authGuards, paymentProvider } = deps;

  // 1. POST /v1/checkout/initiate (Unified: STANDARD_ORDER | QUOTE_DEPOSIT | QUOTE_FINAL_BALANCE)
  app.post(
    "/v1/checkout/initiate",
    {
      preHandler: [
        async (req) => {
          await authGuards.resolveOptionalCustomer(req);
          if (req.customerAuth?.readOnly) {
            throw new AppError(403, "FORBIDDEN", "Checkout is forbidden during read-only impersonation.");
          }
          if (req.customerAuth) {
            const csrfCookie = String(req.cookies[COOKIE_NAMES.CUSTOMER_CSRF] ?? "");
            const csrfHeader = String(req.headers["x-csrf-token"] ?? "");
            if (!csrfCookie || !csrfHeader || !safeEqual(csrfCookie, csrfHeader)) {
              throw new AppError(403, "FORBIDDEN", "Invalid or missing CSRF token.");
            }
          }
        },
        // Rate limit: keyed by customerId for L1 (allows 100-VU distinct L1 race) or IP for L0 guests
        createRateLimitHook(redisBreaker, {
          prefix: "checkout_init",
          limit: 10,
          windowSeconds: 60,
          keyFn: (req) => req.customerAuth?.sub ?? req.clientIp,
        }),
        createIdempotencyPreHandler(redisBreaker, "checkout_initiate"),
      ],
    },
    async (req, reply) => {
      const body = CheckoutInitiateSchema.parse(req.body);
      const gateway = body.gateway ?? env.ACTIVE_PAYMENT_GATEWAY;

      // ======================================================================
      // A. STANDARD HANDCRAFTED ORDER CHECKOUT
      // ======================================================================
      if (body.kind === "STANDARD_ORDER") {
        const cartOwnerId = req.customerAuth?.sub ?? req.guestSessionId;
        if (!cartOwnerId) {
          throw new AppError(400, "VALIDATION_ERROR", "Cart is empty.");
        }

        const rawCart = await redisBreaker.exec((r) => r.hgetall(`cart:${cartOwnerId}`));
        const cartEntries = Object.entries(rawCart)
          .map(([variantId, qty]) => ({ variantId, quantity: Number.parseInt(qty, 10) || 0 }))
          .filter((x) => x.quantity > 0);
        if (cartEntries.length === 0) {
          throw new AppError(400, "VALIDATION_ERROR", "Cart is empty.");
        }

        // Validate PackagingOption if supplied (soft-deleted or inactive -> 400 INVALID_PACKAGING)
        let packaging: { id: string; name: string; price: string } | null = null;
        if (body.packagingOptionId) {
          const pkg = await prisma.packagingOption.findFirst({
            where: { id: body.packagingOptionId, deletedAt: null, isActive: true },
          });
          if (!pkg) {
            throw new AppError(
              400,
              "INVALID_PACKAGING",
              "Selected packaging option is no longer available."
            );
          }
          packaging = { id: pkg.id, name: pkg.name, price: pkg.price.toFixed(2) };
        }

        // Resolve Customer + Shipping Address Snapshot
        let customerId: string;
        let customerEmail: string;
        let isGuestCheckout = false;
        let shippingSnapshot: Record<string, unknown>;

        if (req.customerAuth) {
          const cus = await prisma.customer.findUnique({
            where: { id: req.customerAuth.sub },
          });
          if (!cus || cus.deletedAt) {
            throw new AppError(401, "UNAUTHORIZED", "Customer account unavailable.");
          }
          customerId = cus.id;
          customerEmail = cus.email;

          if (body.addressId) {
            const addr = await prisma.customerAddress.findFirst({
              where: { id: body.addressId, customerId: cus.id },
            });
            if (!addr) {
              throw new AppError(404, "NOT_FOUND", "Saved shipping address not found.");
            }
            shippingSnapshot = {
              recipientName: addr.recipientName,
              phone: addr.phone,
              line1: addr.line1,
              line2: addr.line2,
              city: addr.city,
              state: addr.state,
              postalCode: addr.postalCode,
              country: addr.country,
            };
          } else if (body.shippingAddress) {
            shippingSnapshot = body.shippingAddress;
          } else {
            throw new AppError(400, "VALIDATION_ERROR", "Shipping address or addressId is required.");
          }
        } else {
          if (!body.customerEmail || !body.shippingAddress) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Guest checkout requires customerEmail and shippingAddress."
            );
          }
          isGuestCheckout = true;
          customerEmail = body.customerEmail;
          shippingSnapshot = body.shippingAddress;

          const existingCus = await prisma.customer.findUnique({
            where: { email: customerEmail },
          });
          if (existingCus?.deletedAt) {
            throw new AppError(409, "ACCOUNT_DELETION_PENDING", "Account deletion is pending for this email.");
          }
          const cus = existingCus
            ? existingCus
            : await prisma.customer.create({
                data: {
                  email: customerEmail,
                  name: body.shippingAddress.recipientName,
                  isGuest: true,
                },
              });
          customerId = cus.id;
        }

        // Hydrate variants from PostgreSQL (authoritative server-side INR prices & inventory)
        const variants = await prisma.variant.findMany({
          where: {
            id: { in: cartEntries.map((e) => e.variantId) },
            deletedAt: null,
            product: { deletedAt: null, isPublished: true },
          },
          include: { product: { select: { title: true } } },
        });
        if (variants.length !== cartEntries.length) {
          throw new AppError(400, "VALIDATION_ERROR", "One or more cart items are no longer available.");
        }

        const variantMap = new Map(variants.map((v) => [v.id, v]));
        const lockItems = cartEntries.map((e) => {
          const v = variantMap.get(e.variantId)!;
          return {
            variantId: v.id,
            dbInventoryCount: v.inventoryCount,
            requestedQty: e.quantity,
          };
        });

        // Atomic Lua Lock Acquisition (sorted + compensating rollback; 503 if Redis down)
        const lockResult = await acquireVariantLocks(redisBreaker, customerId, lockItems);
        if (!lockResult.acquired) {
          throw new AppError(
            409,
            "ITEM_LOCKED",
            "One or more items in your cart are currently reserved by another buyer."
          );
        }

        const financials = computeOrderFinancials({
          items: cartEntries.map((e) => ({
            unitPrice: variantMap.get(e.variantId)!.price.toFixed(2),
            quantity: e.quantity,
          })),
          packagingPrice: packaging?.price ?? "0.00",
          taxRateLocked: env.DEFAULT_TAX_RATE,
        });

        const rawGuestToken = randomToken(32);

        try {
          const created = await prisma.$transaction(async (tx) => {
            const order = await tx.order.create({
              data: {
                customerId,
                customerEmailSnapshot: customerEmail,
                status: "PENDING",
                packagingOptionId: packaging?.id ?? null,
                packagingNameSnapshot: packaging?.name ?? null,
                packagingPriceSnapshot: financials.packagingPrice,
                subtotalAmount: financials.subtotalAmount,
                taxRateLocked: financials.taxRateLocked,
                taxAmount: financials.taxAmount,
                totalAmount: financials.totalAmount,
                shippingAddressJson: shippingSnapshot as Prisma.InputJsonValue,
                items: {
                  create: cartEntries.map((e) => {
                    const v = variantMap.get(e.variantId)!;
                    return {
                      variantId: v.id,
                      quantity: e.quantity,
                      unitPriceSnapshot: v.price,
                      productTitleSnapshot: v.product.title,
                      variantLabelSnapshot: v.label,
                    };
                  }),
                },
                guestAccessToken: {
                  create: {
                    tokenHash: sha256Hex(rawGuestToken),
                    expiresAt: new Date(Date.now() + GUEST_TOKEN_TTL_MS),
                  },
                },
              },
            });

            const session = await paymentProvider.createCheckoutSession({
              gateway,
              referenceId: order.id,
              referenceNumber: order.orderNumber,
              amountInr: financials.totalAmount,
              currency: "INR",
              successUrl: `${env.STOREFRONT_ORIGIN}/checkout/success?order=${order.orderNumber}`,
              cancelUrl: `${env.STOREFRONT_ORIGIN}/checkout`,
              customerEmail,
            });

            const payment = await tx.payment.create({
              data: {
                orderId: order.id,
                paymentType: "STANDARD_ORDER",
                gateway,
                gatewaySessionId: session.gatewaySessionId,
                amount: financials.totalAmount,
                currency: "INR",
                status: "INITIATED",
              },
            });

            return { order, payment, checkoutUrl: session.checkoutUrl };
          });

          return reply.code(201).send({
            data: {
              orderId: created.order.id,
              orderNumber: created.order.orderNumber,
              paymentId: created.payment.id,
              gatewaySessionId: created.payment.gatewaySessionId,
              checkoutUrl: created.checkoutUrl,
              totalAmount: created.order.totalAmount.toFixed(2),
              expiresInSeconds: LOCK_TTL_SECONDS,
              ...(isGuestCheckout ? { guestAccessToken: rawGuestToken } : {}),
            },
          });
        } catch (err) {
          // Compensate Redis locks if DB/gateway creation fails
          await releaseVariantLocks(
            redisBreaker,
            customerId,
            lockItems.map((i) => i.variantId)
          ).catch(() => {});
          throw err;
        }
      }

      // ======================================================================
      // B. CUSTOM QUOTE DEPOSIT OR FINAL BALANCE CHECKOUT
      // ======================================================================
      if (!req.customerAuth) {
        throw new AppError(401, "UNAUTHORIZED", "Authentication required to pay a custom quote.");
      }

      const quote = await prisma.quote.findUnique({
        where: { id: body.quoteId },
        include: { request: { include: { customer: true } } },
      });
      if (!quote || quote.request.customerId !== req.customerAuth.sub) {
        throw new AppError(404, "NOT_FOUND", "Quote not found.");
      }

      const isDeposit = body.kind === "QUOTE_DEPOSIT";
      const requiredStatus = isDeposit ? "ACCEPTED" : "FINAL_PAYMENT_PENDING";
      if (quote.status !== requiredStatus) {
        throw new AppError(
          409,
          "INVALID_STATE_TRANSITION",
          `Quote must be in ${requiredStatus} state for ${body.kind}.`
        );
      }

      const lockPhase = isDeposit ? "DEPOSIT" : "FINAL_BALANCE";
      const acquired = await acquireQuoteLock(
        redisBreaker,
        quote.id,
        lockPhase,
        req.customerAuth.sub
      );
      if (!acquired) {
        throw new AppError(409, "ITEM_LOCKED", "A payment session for this quote is already active.");
      }

      const payAmount = isDeposit
        ? quote.depositAmount.toFixed(2)
        : quote.balanceAmount.toFixed(2);

      try {
        const session = await paymentProvider.createCheckoutSession({
          gateway,
          referenceId: quote.id,
          referenceNumber: quote.quoteNumber,
          amountInr: payAmount,
          currency: "INR",
          successUrl: `${env.STOREFRONT_ORIGIN}/account/quotes/${quote.id}`,
          cancelUrl: `${env.STOREFRONT_ORIGIN}/account/quotes/${quote.id}`,
          customerEmail: quote.request.customer.email,
        });

        const payment = await prisma.payment.create({
          data: {
            quoteId: quote.id,
            paymentType: body.kind,
            gateway,
            gatewaySessionId: session.gatewaySessionId,
            amount: payAmount,
            currency: "INR",
            status: "INITIATED",
          },
        });

        return reply.code(201).send({
          data: {
            quoteId: quote.id,
            quoteNumber: quote.quoteNumber,
            paymentId: payment.id,
            gatewaySessionId: payment.gatewaySessionId,
            checkoutUrl: session.checkoutUrl,
            amount: payAmount,
            expiresInSeconds: LOCK_TTL_SECONDS,
          },
        });
      } catch (err) {
        await releaseQuoteLock(redisBreaker, quote.id, lockPhase, req.customerAuth.sub).catch(
          () => {}
        );
        throw err;
      }
    }
  );

  // 2. DELETE /v1/checkout/lock (Owner-verified release — Buyer B cannot release Buyer A's lock)
  app.delete("/v1/checkout/lock", async (req, reply) => {
    await authGuards.resolveOptionalCustomer(req);
    const body = CheckoutLockReleaseSchema.parse(req.body ?? { kind: "STANDARD_ORDER" });
    const ownerId = req.customerAuth?.sub ?? req.guestSessionId;
    if (!ownerId) {
      return reply.code(200).send({ data: { released: 0 } });
    }

    if (body.kind === "STANDARD_ORDER") {
      const rawCart = await redisBreaker.exec((r) => r.hgetall(`cart:${ownerId}`));
      const variantIds = Object.keys(rawCart);
      const released = await releaseVariantLocks(redisBreaker, ownerId, variantIds);
      return reply.code(200).send({ data: { released } });
    }

    if (!body.quoteId) {
      throw new AppError(400, "VALIDATION_ERROR", "quoteId is required to release a quote lock.");
    }
    const phase = body.kind === "QUOTE_DEPOSIT" ? "DEPOSIT" : "FINAL_BALANCE";
    const released = await releaseQuoteLock(redisBreaker, body.quoteId, phase, ownerId);
    return reply.code(200).send({ data: { released } });
  });

  // 3. POST /v1/checkout/demo-confirm (Settles simulated MockPaymentProvider sessions in demo mode)
  app.post("/v1/checkout/demo-confirm", async (req, reply) => {
    await authGuards.resolveOptionalCustomer(req);
    const hasLiveStripe = Boolean(process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("dev"));
    const hasLiveRazorpay = Boolean(process.env.RAZORPAY_KEY_SECRET && !process.env.RAZORPAY_KEY_SECRET.includes("dev"));
    if (hasLiveStripe && hasLiveRazorpay) {
      throw new AppError(403, "FORBIDDEN", "Simulated payment confirmation is disabled in live mode.");
    }

    const body = z
      .object({
        gatewaySessionId: z.string().trim().min(8).max(160),
      })
      .strict()
      .parse(req.body);

    if (!body.gatewaySessionId.startsWith("cs_test_") && !body.gatewaySessionId.startsWith("plink_test_")) {
      throw new AppError(400, "VALIDATION_ERROR", "Only demo payment sessions can be confirmed here.");
    }

    const payment = await prisma.payment.findFirst({
      where: { gatewaySessionId: body.gatewaySessionId },
      include: {
        order: { include: { items: true } },
        quote: true,
      },
    });

    if (!payment) {
      throw new AppError(404, "NOT_FOUND", "Demo payment session not found.");
    }

    if (payment.status === "SUCCEEDED") {
      return reply.code(200).send({
        data: {
          settled: true,
          paymentId: payment.id,
          orderNumber: payment.order?.orderNumber ?? null,
          quoteId: payment.quoteId ?? null,
        },
      });
    }

    const demoTxId = `demo_tx_${crypto.randomBytes(8).toString("hex")}`;

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "SUCCEEDED",
          gatewayTxId: demoTxId,
        },
      });

      if (payment.paymentType === "STANDARD_ORDER" && payment.order) {
        await tx.order.update({
          where: { id: payment.order.id },
          data: {
            status: "PAID",
            
          },
        });
        for (const item of payment.order.items) {
          await tx.variant.updateMany({
            where: { id: item.variantId, inventoryCount: { gte: item.quantity } },
            data: { inventoryCount: { decrement: item.quantity } },
          });
        }
      } else if (payment.paymentType === "QUOTE_DEPOSIT" && payment.quote) {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: {
            status: "DEPOSIT_PAID",
            
          },
        });
      } else if (payment.paymentType === "QUOTE_FINAL_BALANCE" && payment.quote) {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: {
            status: "COMPLETED",
            
          },
        });
      }
    });

    if (payment.paymentType === "STANDARD_ORDER" && payment.order) {
      const variantIds = payment.order.items.map((i) => i.variantId);
      await releaseVariantLocks(redisBreaker, payment.order.customerId, variantIds).catch(() => {});
      await redisBreaker.exec(async (r) => {
        await r.del(`cart:${payment.order!.customerId}`);
        if (req.guestSessionId) {
          await r.del(`cart:${req.guestSessionId}`);
        }
      }).catch(() => {});
    } else if (payment.quoteId && req.customerAuth?.sub) {
      const phase = payment.paymentType === "QUOTE_DEPOSIT" ? "DEPOSIT" : "FINAL_BALANCE";
      await releaseQuoteLock(redisBreaker, payment.quoteId, phase, req.customerAuth.sub).catch(() => {});
    }

    return reply.code(200).send({
      data: {
        settled: true,
        paymentId: payment.id,
        orderNumber: payment.order?.orderNumber ?? null,
        quoteId: payment.quoteId ?? null,
      },
    });
  });

}
