import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { CartItemAddSchema, CartItemUpdateSchema } from "@craftique/shared";
import type { AppEnv } from "../../config/env.js";
import type { RedisCircuitBreaker } from "../../config/redis.js";
import { AppError } from "../../lib/errors.js";
import { signCookieValue } from "../../lib/crypto.js";
import { COOKIE_NAMES, type createAuthGuards } from "../../plugins/auth-context.js";

const CART_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_QTY_PER_VARIANT = 10;

export interface CartRoutesDeps {
  env: AppEnv;
  prisma: PrismaClient;
  redisBreaker: RedisCircuitBreaker;
  authGuards: ReturnType<typeof createAuthGuards>;
}

export function registerCartRoutes(app: FastifyInstance, deps: CartRoutesDeps): void {
  const { env, prisma, redisBreaker, authGuards } = deps;

  async function resolveCartOwner(
    req: FastifyRequest,
    reply: FastifyReply,
    createGuestIfMissing: boolean
  ): Promise<{ ownerId: string; cartKey: string } | null> {
    await authGuards.resolveOptionalCustomer(req);
    if (req.customerAuth) {
      if (
        req.customerAuth.readOnly &&
        req.method !== "GET" &&
        req.method !== "HEAD"
      ) {
        throw new AppError(403, "FORBIDDEN", "Cart mutations are forbidden during read-only impersonation.");
      }
      return {
        ownerId: req.customerAuth.sub,
        cartKey: `cart:${req.customerAuth.sub}`,
      };
    }

    if (req.guestSessionId) {
      return {
        ownerId: req.guestSessionId,
        cartKey: `cart:${req.guestSessionId}`,
      };
    }

    if (!createGuestIfMissing) return null;

    const newGsid = `gsid_${crypto.randomUUID()}`;
    const signed = signCookieValue(newGsid, env.COOKIE_SIGNING_SECRET);
    reply.setCookie(COOKIE_NAMES.GUEST_SID, signed, {
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      maxAge: CART_TTL_SECONDS,
    });
    req.guestSessionId = newGsid;
    return { ownerId: newGsid, cartKey: `cart:${newGsid}` };
  }

  async function hydrateCart(cartKey: string) {
    const raw = await redisBreaker.exec((r) => r.hgetall(cartKey));
    const entries = Object.entries(raw)
      .map(([variantId, q]) => ({ variantId, quantity: Number.parseInt(q, 10) || 0 }))
      .filter((x) => x.quantity > 0);

    if (entries.length === 0) {
      return { items: [], itemCount: 0 };
    }

    const variants = await prisma.variant.findMany({
      where: {
        id: { in: entries.map((e) => e.variantId) },
        deletedAt: null,
        product: { deletedAt: null, isPublished: true },
      },
      include: {
        product: { select: { id: true, title: true, slug: true, imageKeys: true } },
      },
    });

    const byId = new Map(variants.map((v) => [v.id, v]));
    const items = entries
      .map((e) => {
        const v = byId.get(e.variantId);
        if (!v) return null;
        return {
          variantId: v.id,
          sku: v.sku,
          label: v.label,
          unitPrice: v.price.toFixed(2),
          quantity: e.quantity,
          availableInventory: v.inventoryCount,
          product: v.product,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
    return { items, itemCount };
  }

  // 1. GET /v1/cart
  app.get("/v1/cart", async (req, reply) => {
    const owner = await resolveCartOwner(req, reply, false);
    if (!owner) {
      return reply.code(200).send({ data: { items: [], itemCount: 0 } });
    }
    const cart = await hydrateCart(owner.cartKey);
    return reply.code(200).send({ data: cart });
  });

  // 2. POST /v1/cart/items
  app.post("/v1/cart/items", async (req, reply) => {
    const owner = (await resolveCartOwner(req, reply, true))!;
    const body = CartItemAddSchema.parse(req.body);

    const variant = await prisma.variant.findFirst({
      where: {
        id: body.variantId,
        deletedAt: null,
        product: { deletedAt: null, isPublished: true },
      },
    });
    if (!variant) {
      throw new AppError(404, "NOT_FOUND", "Variant not found or unpublished.");
    }
    if (variant.inventoryCount <= 0) {
      throw new AppError(409, "ITEM_LOCKED", "This handcrafted piece is currently out of stock.");
    }

    await redisBreaker.exec(async (r) => {
      const existing = Number.parseInt((await r.hget(owner.cartKey, body.variantId)) ?? "0", 10) || 0;
      const nextQty = Math.min(MAX_QTY_PER_VARIANT, Math.min(variant.inventoryCount, existing + body.quantity));
      await r.hset(owner.cartKey, body.variantId, String(nextQty));
      await r.expire(owner.cartKey, CART_TTL_SECONDS);
    });

    const cart = await hydrateCart(owner.cartKey);
    return reply.code(200).send({ data: cart });
  });

  // 3. PUT /v1/cart/items/:variantId
  app.put("/v1/cart/items/:variantId", async (req, reply) => {
    const owner = await resolveCartOwner(req, reply, false);
    if (!owner) throw new AppError(404, "NOT_FOUND", "Cart not found.");
    const { variantId } = z.object({ variantId: z.string().uuid() }).strict().parse(req.params);
    const body = CartItemUpdateSchema.parse(req.body);

    const variant = await prisma.variant.findFirst({
      where: { id: variantId, deletedAt: null },
    });
    if (!variant || variant.inventoryCount < body.quantity) {
      throw new AppError(409, "ITEM_LOCKED", "Requested quantity exceeds available inventory.");
    }

    await redisBreaker.exec(async (r) => {
      await r.hset(owner.cartKey, variantId, String(body.quantity));
      await r.expire(owner.cartKey, CART_TTL_SECONDS);
    });

    const cart = await hydrateCart(owner.cartKey);
    return reply.code(200).send({ data: cart });
  });

  // 4. DELETE /v1/cart/items/:variantId
  app.delete("/v1/cart/items/:variantId", async (req, reply) => {
    const owner = await resolveCartOwner(req, reply, false);
    if (!owner) return reply.code(200).send({ data: { items: [], itemCount: 0 } });
    const { variantId } = z.object({ variantId: z.string().uuid() }).strict().parse(req.params);

    await redisBreaker.exec((r) => r.hdel(owner.cartKey, variantId));
    const cart = await hydrateCart(owner.cartKey);
    return reply.code(200).send({ data: cart });
  });

  // 5. DELETE /v1/cart
  app.delete("/v1/cart", async (req, reply) => {
    const owner = await resolveCartOwner(req, reply, false);
    if (owner) {
      await redisBreaker.exec((r) => r.del(owner.cartKey));
    }
    return reply.code(200).send({ data: { items: [], itemCount: 0 } });
  });
}