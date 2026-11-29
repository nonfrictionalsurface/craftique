import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  InrDecimalSchema,
  MediaPresignSchema,
  sanitizeCmsHtml,
  type RevalidateTag,
} from "@craftique/shared";
import type { AppEnv } from "../../config/env.js";
import { AppError, sendPartialCacheWarning } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import {
  assertEtagMatches,
  requireIfMatchDate,
  setEtagHeader,
} from "../../lib/optimistic-lock.js";
import { verifyR2ImageOrPurge, type R2StorageAdapter } from "../../lib/r2-client.js";
import type { StorefrontRevalidator } from "../../lib/revalidate.js";
import type { createAuthGuards } from "../../plugins/auth-context.js";

const CONTENT_TYPE_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

const SlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(180)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case");

const ProductImageKeySchema = z
  .string()
  .regex(/^products\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|avif)$/i);

const PortfolioImageKeySchema = z
  .string()
  .regex(/^portfolio\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|avif)$/i);

const CategoryInputSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    slug: SlugSchema.max(100),
    description: z.string().trim().max(500).nullable().optional(),
    displayOrder: z.number().int().min(0).max(10000).default(0),
  })
  .strict();

const ProductInputSchema = z
  .object({
    categoryId: z.string().uuid(),
    title: z.string().trim().min(2).max(160),
    slug: SlugSchema,
    description: z.string().trim().min(5).max(5000),
    materialTags: z.array(z.string().trim().toLowerCase().min(1).max(60)).max(20).default([]),
    handmadeSpecsJson: z.record(z.string().max(60), z.union([z.string().max(200), z.number(), z.boolean()])).default({}),
    imageKeys: z.array(ProductImageKeySchema).max(10).default([]),
    isPublished: z.boolean().default(false),
  })
  .strict();

const VariantCreateSchema = z
  .object({
    sku: z.string().trim().min(2).max(64),
    label: z.string().trim().min(1).max(100),
    price: InrDecimalSchema,
    inventoryCount: z.number().int().min(0).max(10000).default(1),
    lowStockThreshold: z.number().int().min(0).max(1000).default(1),
  })
  .strict();

const VariantUpdateSchema = z
  .object({
    sku: z.string().trim().min(2).max(64).optional(),
    label: z.string().trim().min(1).max(100).optional(),
    price: InrDecimalSchema.optional(),
    inventoryCount: z.number().int().min(0).max(10000).optional(),
    lowStockThreshold: z.number().int().min(0).max(1000).optional(),
    inventoryNote: z.string().trim().max(255).optional(),
  })
  .strict();

const PackagingInputSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().min(2).max(300),
    price: InrDecimalSchema,
    isActive: z.boolean().default(true),
  })
  .strict();

const PortfolioInputSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    slug: SlugSchema,
    description: z.string().trim().min(5).max(5000),
    imageKey: PortfolioImageKeySchema,
    linkedProductId: z.string().uuid().nullable().optional(),
    displayOrder: z.number().int().min(0).max(10000).default(0),
    isPublished: z.boolean().default(false),
  })
  .strict();

const CmsInputSchema = z
  .object({
    slug: SlugSchema.max(100),
    title: z.string().trim().min(2).max(160),
    bodyHtml: z.string().trim().min(1).max(20000),
    isPublished: z.boolean().default(false),
  })
  .strict();

export interface AdminContentDeps {
  env: AppEnv;
  prisma: PrismaClient;
  authGuards: ReturnType<typeof createAuthGuards>;
  r2Client: R2StorageAdapter;
  revalidator: StorefrontRevalidator;
}

async function sendWithRevalidate<T>(
  reply: FastifyReply,
  revalidator: StorefrontRevalidator,
  tags: RevalidateTag[],
  statusCode: number,
  data: T
) {
  const rev = await revalidator.revalidate(tags);
  if (!rev.ok) {
    return sendPartialCacheWarning(reply, data);
  }
  return reply.code(statusCode).send({ data });
}

export function registerAdminContentRoutes(
  app: FastifyInstance,
  deps: AdminContentDeps
): void {
  const { env, prisma, authGuards, r2Client, revalidator } = deps;
  const adminOnly = { preHandler: [authGuards.requireAdmin] };

  // ==========================================================================
  // 1. DIRECT-TO-R2 PRESIGN (Server-minted UUID key; bound ContentLength & Type)
  // ==========================================================================
  app.post("/v1/admin/media/presign", adminOnly, async (req, reply) => {
    const body = MediaPresignSchema.parse(req.body);
    const ext = CONTENT_TYPE_TO_EXT[body.contentType]!;
    const objectKey = `${body.folder}/${crypto.randomUUID()}.${ext}`;
    const { uploadUrl } = await r2Client.presignPut({
      objectKey,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
      expiresInSeconds: 300,
    });
    return reply.code(200).send({
      data: {
        uploadUrl,
        objectKey,
        previewUrl: `${env.CDN_BASE_URL}/${objectKey}`,
        expiresInSeconds: 300,
      },
    });
  });

  // ==========================================================================
  // 2. CATEGORIES CRUD
  // ==========================================================================
  app.get("/v1/admin/categories", adminOnly, async (_req, reply) => {
    const rows = await prisma.category.findMany({
      where: { deletedAt: null },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
    });
    return reply.code(200).send({ data: rows });
  });

  app.post("/v1/admin/categories", adminOnly, async (req, reply) => {
    const body = CategoryInputSchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.category.create({
        data: { ...body, description: body.description ?? null },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CATEGORY_CREATED",
        entityType: "Category",
        entityId: row.id,
        changesJson: body,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });
    setEtagHeader(reply, created.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["products"], 201, created);
  });

  app.put("/v1/admin/categories/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = CategoryInputSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.category.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Category not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.category.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { ...body, description: body.description ?? null },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Category modified concurrently.");

      const row = await tx.category.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CATEGORY_UPDATED",
        entityType: "Category",
        entityId: id,
        changesJson: body,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["products"], 200, updated);
  });

  app.delete("/v1/admin/categories/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.category.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Category not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.category.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Category modified concurrently.");

      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CATEGORY_SOFT_DELETED",
        entityType: "Category",
        entityId: id,
        changesJson: { slug: existing.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    return sendWithRevalidate(reply, revalidator, ["products"], 200, { deleted: true });
  });

  // ==========================================================================
  // 3. PRODUCTS CRUD (Verifies R2 4KB magic bytes on every imageKey)
  // ==========================================================================
  app.get("/v1/admin/products", adminOnly, async (_req, reply) => {
    const rows = await prisma.product.findMany({
      where: { deletedAt: null },
      include: { variants: { where: { deletedAt: null } } },
      orderBy: { createdAt: "desc" },
    });
    return reply.code(200).send({ data: rows });
  });

  app.post("/v1/admin/products", adminOnly, async (req, reply) => {
    const body = ProductInputSchema.parse(req.body);
    for (const key of body.imageKeys) {
      await verifyR2ImageOrPurge(r2Client, key);
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.product.create({
        data: {
          ...body,
          handmadeSpecsJson: body.handmadeSpecsJson as Prisma.InputJsonValue,
        },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PRODUCT_CREATED",
        entityType: "Product",
        entityId: row.id,
        changesJson: { slug: row.slug, title: row.title },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, created.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["products"], 201, created);
  });

  app.put("/v1/admin/products/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = ProductInputSchema.parse(req.body);

    const existingBefore = await prisma.product.findFirst({ where: { id, deletedAt: null } });
    if (!existingBefore) throw new AppError(404, "NOT_FOUND", "Product not found.");
    assertEtagMatches(expectedAt, existingBefore.updatedAt);

    const prevKeys = new Set(existingBefore.imageKeys);
    for (const key of body.imageKeys) {
      if (!prevKeys.has(key)) {
        await verifyR2ImageOrPurge(r2Client, key);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.product.updateMany({
        where: { id, updatedAt: existingBefore.updatedAt, deletedAt: null },
        data: {
          ...body,
          handmadeSpecsJson: body.handmadeSpecsJson as Prisma.InputJsonValue,
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Product modified concurrently.");
      const row = await tx.product.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PRODUCT_UPDATED",
        entityType: "Product",
        entityId: id,
        changesJson: { slug: row.slug, isPublished: row.isPublished },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["products"], 200, updated);
  });

  app.delete("/v1/admin/products/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Product not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const now = new Date();
      const res = await tx.product.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: now, isPublished: false },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Product modified concurrently.");
      await tx.variant.updateMany({
        where: { productId: id, deletedAt: null },
        data: { deletedAt: now },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PRODUCT_SOFT_DELETED",
        entityType: "Product",
        entityId: id,
        changesJson: { slug: existing.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    return sendWithRevalidate(reply, revalidator, ["products"], 200, { deleted: true });
  });

  // ==========================================================================
  // 4. VARIANTS CRUD + APPEND-ONLY INVENTORY HISTORY
  // ==========================================================================
  app.post("/v1/admin/products/:productId/variants", adminOnly, async (req, reply) => {
    const { productId } = z.object({ productId: z.string().uuid() }).strict().parse(req.params);
    const body = VariantCreateSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, deletedAt: null } });
      if (!product) throw new AppError(404, "NOT_FOUND", "Product not found.");

      const row = await tx.variant.create({
        data: { productId, ...body },
      });
      if (body.inventoryCount > 0) {
        await tx.inventoryHistory.create({
          data: {
            variantId: row.id,
            delta: body.inventoryCount,
            resultingCount: body.inventoryCount,
            reason: "RESTOCK",
            actorId: req.adminAuth!.sub,
            note: "Initial variant stock",
          },
        });
      }
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "VARIANT_CREATED",
        entityType: "Variant",
        entityId: row.id,
        changesJson: body,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, created.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["products"], 201, created);
  });

  app.put("/v1/admin/variants/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = VariantUpdateSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.variant.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Variant not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const { inventoryNote, ...updateFields } = body;
      const res = await tx.variant.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: updateFields,
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Variant modified concurrently.");

      const row = await tx.variant.findUniqueOrThrow({ where: { id } });
      if (
        body.inventoryCount !== undefined &&
        body.inventoryCount !== existing.inventoryCount
      ) {
        const delta = body.inventoryCount - existing.inventoryCount;
        await tx.inventoryHistory.create({
          data: {
            variantId: id,
            delta,
            resultingCount: body.inventoryCount,
            reason: delta > 0 ? "RESTOCK" : "MANUAL_ADJUST",
            actorId: req.adminAuth!.sub,
            note: inventoryNote ?? "Admin inventory adjustment",
          },
        });
      }

      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "VARIANT_UPDATED",
        entityType: "Variant",
        entityId: id,
        changesJson: body,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["products"], 200, updated);
  });

  app.delete("/v1/admin/variants/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.variant.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Variant not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.variant.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Variant modified concurrently.");
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "VARIANT_SOFT_DELETED",
        entityType: "Variant",
        entityId: id,
        changesJson: { sku: existing.sku },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    return sendWithRevalidate(reply, revalidator, ["products"], 200, { deleted: true });
  });

  // ==========================================================================
  // 5. PACKAGING OPTIONS CRUD
  // ==========================================================================
  app.get("/v1/admin/packaging-options", adminOnly, async (_req, reply) => {
    const rows = await prisma.packagingOption.findMany({
      where: { deletedAt: null },
      orderBy: { price: "asc" },
    });
    return reply.code(200).send({ data: rows });
  });

  app.post("/v1/admin/packaging-options", adminOnly, async (req, reply) => {
    const body = PackagingInputSchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.packagingOption.create({ data: body });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PACKAGING_CREATED",
        entityType: "PackagingOption",
        entityId: row.id,
        changesJson: body,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });
    setEtagHeader(reply, created.updatedAt);
    return reply.code(201).send({ data: created });
  });

  app.put("/v1/admin/packaging-options/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = PackagingInputSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.packagingOption.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Packaging option not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.packagingOption.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: body,
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Packaging option modified concurrently.");
      const row = await tx.packagingOption.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PACKAGING_UPDATED",
        entityType: "PackagingOption",
        entityId: id,
        changesJson: body,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return reply.code(200).send({ data: updated });
  });

  app.delete("/v1/admin/packaging-options/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.packagingOption.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Packaging option not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.packagingOption.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: new Date(), isActive: false },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Packaging option modified concurrently.");
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PACKAGING_SOFT_DELETED",
        entityType: "PackagingOption",
        entityId: id,
        changesJson: { name: existing.name },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    return reply.code(200).send({ data: { deleted: true } });
  });

  // ==========================================================================
  // 6. PORTFOLIO CRUD (R2 4KB check + ["portfolio"] revalidation)
  // ==========================================================================
  app.get("/v1/admin/portfolio", adminOnly, async (_req, reply) => {
    const rows = await prisma.portfolioItem.findMany({
      where: { deletedAt: null },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
    });
    return reply.code(200).send({ data: rows });
  });

  app.post("/v1/admin/portfolio", adminOnly, async (req, reply) => {
    const body = PortfolioInputSchema.parse(req.body);
    await verifyR2ImageOrPurge(r2Client, body.imageKey);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.portfolioItem.create({
        data: { ...body, linkedProductId: body.linkedProductId ?? null },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PORTFOLIO_CREATED",
        entityType: "PortfolioItem",
        entityId: row.id,
        changesJson: { slug: row.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, created.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["portfolio"], 201, created);
  });

  app.put("/v1/admin/portfolio/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = PortfolioInputSchema.parse(req.body);

    const existing = await prisma.portfolioItem.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Portfolio item not found.");
    assertEtagMatches(expectedAt, existing.updatedAt);

    if (body.imageKey !== existing.imageKey) {
      await verifyR2ImageOrPurge(r2Client, body.imageKey);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.portfolioItem.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { ...body, linkedProductId: body.linkedProductId ?? null },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Portfolio item modified concurrently.");
      const row = await tx.portfolioItem.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PORTFOLIO_UPDATED",
        entityType: "PortfolioItem",
        entityId: id,
        changesJson: { slug: row.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["portfolio"], 200, updated);
  });

  app.delete("/v1/admin/portfolio/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.portfolioItem.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Portfolio item not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.portfolioItem.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: new Date(), isPublished: false },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Portfolio item modified concurrently.");
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "PORTFOLIO_SOFT_DELETED",
        entityType: "PortfolioItem",
        entityId: id,
        changesJson: { slug: existing.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    return sendWithRevalidate(reply, revalidator, ["portfolio"], 200, { deleted: true });
  });

  // ==========================================================================
  // 7. CMS PAGES CRUD (CMS_SANITIZE_PROFILE + ["cms"] revalidation)
  // ==========================================================================
  app.get("/v1/admin/cms", adminOnly, async (_req, reply) => {
    const rows = await prisma.cmsPage.findMany({
      where: { deletedAt: null },
      orderBy: { slug: "asc" },
    });
    return reply.code(200).send({ data: rows });
  });

  app.post("/v1/admin/cms", adminOnly, async (req, reply) => {
    const body = CmsInputSchema.parse(req.body);
    const sanitized = sanitizeCmsHtml(body.bodyHtml);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.cmsPage.create({
        data: {
          slug: body.slug,
          title: body.title,
          bodyHtmlSanitized: sanitized,
          isPublished: body.isPublished,
        },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CMS_PAGE_CREATED",
        entityType: "CmsPage",
        entityId: row.id,
        changesJson: { slug: row.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, created.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["cms"], 201, created);
  });

  app.put("/v1/admin/cms/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = CmsInputSchema.parse(req.body);
    const sanitized = sanitizeCmsHtml(body.bodyHtml);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.cmsPage.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "CMS page not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.cmsPage.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: {
          slug: body.slug,
          title: body.title,
          bodyHtmlSanitized: sanitized,
          isPublished: body.isPublished,
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "CMS page modified concurrently.");
      const row = await tx.cmsPage.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CMS_PAGE_UPDATED",
        entityType: "CmsPage",
        entityId: id,
        changesJson: { slug: row.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    return sendWithRevalidate(reply, revalidator, ["cms"], 200, updated);
  });

  app.delete("/v1/admin/cms/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.cmsPage.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "CMS page not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.cmsPage.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: new Date(), isPublished: false },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "CMS page modified concurrently.");
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "CMS_PAGE_SOFT_DELETED",
        entityType: "CmsPage",
        entityId: id,
        changesJson: { slug: existing.slug },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    return sendWithRevalidate(reply, revalidator, ["cms"], 200, { deleted: true });
  });
}