import type { FastifyInstance } from "fastify";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { ProductListQuerySchema } from "@craftique/shared";
import { AppError } from "../../lib/errors.js";
import { decodeProductCursor, encodeProductCursor } from "../../lib/cursor.js";
import { setEtagHeader } from "../../lib/optimistic-lock.js";

const PUBLIC_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300";

export interface PublicCatalogDeps {
  prisma: PrismaClient;
}

export function registerPublicCatalogRoutes(
  app: FastifyInstance,
  deps: PublicCatalogDeps
): void {
  const { prisma } = deps;

  // 1. GET /v1/categories
  app.get("/v1/categories", async (_req, reply) => {
    const categories = await prisma.category.findMany({
      where: { deletedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        displayOrder: true,
      },
    });
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: categories });
  });

  // 2. GET /v1/products (Keyset pagination + GIN materialTags filter + deterministic tie-breaking)
  app.get("/v1/products", async (req, reply) => {
    const query = ProductListQuerySchema.parse(req.query);
    const decodedCursor = query.cursor
      ? decodeProductCursor(query.cursor, query.sort)
      : null;

    const whereClauses: Prisma.Sql[] = [
      Prisma.sql`p."deletedAt" IS NULL`,
      Prisma.sql`p."isPublished" = true`,
      Prisma.sql`c."deletedAt" IS NULL`,
    ];

    if (query.category) {
      whereClauses.push(Prisma.sql`c."slug" = ${query.category}`);
    }
    if (query.material) {
      // Uses idx_product_material_tags_gin (GIN containment operator @>)
      whereClauses.push(
        Prisma.sql`p."materialTags" @> ARRAY[${query.material}]::text[]`
      );
    }

    const whereSql = Prisma.join(whereClauses, " AND ");

    let cursorWhere = Prisma.sql`TRUE`;
    let orderBySql = Prisma.sql`"createdAt" DESC, "id" DESC`;

    if (query.sort === "newest") {
      orderBySql = Prisma.sql`"createdAt" DESC, "id" DESC`;
      if (decodedCursor && decodedCursor.sort === "newest") {
        const cDate = new Date(decodedCursor.createdAt);
        cursorWhere = Prisma.sql`("createdAt" < ${cDate} OR ("createdAt" = ${cDate} AND "id" < ${decodedCursor.id}::uuid))`;
      }
    } else if (query.sort === "price_asc") {
      orderBySql = Prisma.sql`"minPrice" ASC, "id" ASC`;
      if (decodedCursor && decodedCursor.sort === "price_asc") {
        cursorWhere = Prisma.sql`("minPrice" > ${decodedCursor.price}::decimal OR ("minPrice" = ${decodedCursor.price}::decimal AND "id" > ${decodedCursor.id}::uuid))`;
      }
    } else {
      orderBySql = Prisma.sql`"minPrice" DESC, "id" DESC`;
      if (decodedCursor && decodedCursor.sort === "price_desc") {
        cursorWhere = Prisma.sql`("minPrice" < ${decodedCursor.price}::decimal OR ("minPrice" = ${decodedCursor.price}::decimal AND "id" < ${decodedCursor.id}::uuid))`;
      }
    }

    const fetchLimit = query.limit + 1;
    const rows = await prisma.$queryRaw<
      Array<{ id: string; createdAt: Date; minPrice: Prisma.Decimal }>
    >(Prisma.sql`
      WITH product_prices AS (
        SELECT
          p."id",
          p."createdAt",
          COALESCE(MIN(v."price"), 0::decimal(10, 2)) AS "minPrice"
        FROM "Product" p
        INNER JOIN "Category" c ON c."id" = p."categoryId"
        LEFT JOIN "Variant" v ON v."productId" = p."id" AND v."deletedAt" IS NULL
        WHERE ${whereSql}
        GROUP BY p."id", p."createdAt"
      )
      SELECT "id", "createdAt", "minPrice"
      FROM product_prices
      WHERE ${cursorWhere}
      ORDER BY ${orderBySql}
      LIMIT ${fetchLimit}
    `);

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
    const ids = pageRows.map((r) => r.id);

    const products = ids.length
      ? await prisma.product.findMany({
          where: { id: { in: ids } },
          include: {
            category: { select: { id: true, name: true, slug: true } },
            variants: {
              where: { deletedAt: null },
              orderBy: { price: "asc" },
              select: {
                id: true,
                sku: true,
                label: true,
                price: true,
                inventoryCount: true,
                lowStockThreshold: true,
              },
            },
          },
        })
      : [];

    const byId = new Map(products.map((p) => [p.id, p]));
    const ordered = pageRows
      .map((r) => {
        const prod = byId.get(r.id);
        if (!prod) return null;
        return {
          ...prod,
          minPrice: r.minPrice.toFixed(2),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let nextCursor: string | null = null;
    if (hasMore && pageRows.length > 0) {
      const last = pageRows[pageRows.length - 1]!;
      nextCursor =
        query.sort === "newest"
          ? encodeProductCursor({
              sort: "newest",
              createdAt: last.createdAt.toISOString(),
              id: last.id,
            })
          : encodeProductCursor({
              sort: query.sort,
              price: last.minPrice.toFixed(2),
              id: last.id,
            });
    }

    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({
      data: ordered,
      meta: {
        limit: query.limit,
        hasMore,
        nextCursor,
      },
    });
  });

  // 3. GET /v1/products/:slug
  app.get("/v1/products/:slug", async (req, reply) => {
    const { slug } = z.object({ slug: z.string().min(1).max(180) }).strict().parse(req.params);
    const product = await prisma.product.findFirst({
      where: { slug, deletedAt: null, isPublished: true, category: { deletedAt: null } },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: {
          where: { deletedAt: null },
          orderBy: { price: "asc" },
          select: {
            id: true,
            sku: true,
            label: true,
            price: true,
            inventoryCount: true,
            lowStockThreshold: true,
          },
        },
      },
    });
    if (!product) {
      throw new AppError(404, "NOT_FOUND", "Product not found.");
    }
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: product });
  });

  // 4. GET /v1/packaging-options
  app.get("/v1/packaging-options", async (_req, reply) => {
    const options = await prisma.packagingOption.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: { price: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
      },
    });
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: options });
  });

  // 5. GET /v1/portfolio
  app.get("/v1/portfolio", async (_req, reply) => {
    const items = await prisma.portfolioItem.findMany({
      where: { deletedAt: null, isPublished: true },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        imageKey: true,
        linkedProductId: true,
        displayOrder: true,
      },
    });
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: items });
  });

  // 6. GET /v1/theme
  app.get("/v1/theme", async (_req, reply) => {
    const theme = await prisma.themeSetting.findUnique({
      where: { id: "ACTIVE_THEME" },
    });
    if (!theme) {
      throw new AppError(404, "NOT_FOUND", "Active theme not initialized.");
    }
    setEtagHeader(reply, theme.updatedAt);
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: theme });
  });

  // 7. GET /v1/popups/active
  app.get("/v1/popups/active", async (_req, reply) => {
    const now = new Date();
    const campaigns = await prisma.popupCampaign.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        name: true,
        archetype: true,
        motionPreset: true,
        headline: true,
        bodyHtmlSanitized: true,
        badgeText: true,
        imageKey: true,
        primaryCtaLabel: true,
        primaryCtaPath: true,
        secondaryCtaLabel: true,
        secondaryCtaPath: true,
        styleTokensJson: true,
        triggerRulesJson: true,
        targetRoutesJson: true,
        audience: true,
        frequencyCap: true,
        priority: true,
        startsAt: true,
        endsAt: true,
      },
    });
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: campaigns });
  });

  // 8. GET /v1/cms/:slug
  app.get("/v1/cms/:slug", async (req, reply) => {
    const { slug } = z.object({ slug: z.string().min(1).max(100) }).strict().parse(req.params);
    const page = await prisma.cmsPage.findFirst({
      where: { slug, deletedAt: null, isPublished: true },
      select: {
        id: true,
        slug: true,
        title: true,
        bodyHtmlSanitized: true,
        updatedAt: true,
      },
    });
    if (!page) {
      throw new AppError(404, "NOT_FOUND", "CMS page not found.");
    }
    reply.header("Cache-Control", PUBLIC_CACHE_CONTROL);
    return reply.code(200).send({ data: page });
  });
}