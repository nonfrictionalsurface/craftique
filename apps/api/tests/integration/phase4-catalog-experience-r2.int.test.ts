import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createTestHarness } from "../helpers/test-harness.js";

function makePngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeWebpVp8xHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(24, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function makeAvifHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(48);
  buf.writeUInt32BE(20, 0);
  buf.write("ftyp", 4, "ascii");
  buf.write("avif", 8, "ascii");
  buf.writeUInt32BE(20, 20);
  buf.write("ispe", 24, "ascii");
  buf.writeUInt32BE(width, 32);
  buf.writeUInt32BE(height, 36);
  return buf;
}

describe("Phase 4 — Catalog, Keyset Cursors, Design Studio, Popups & R2 4KB Verification", () => {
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

  it("r2_presign_magic_byte_verification accepts valid WebP/AVIF/PNG and purges spoofed or >6000px images", async () => {
    const { cookie } = await h.seedAdminSession();
    const cat = await h.ctx.prisma.category.create({
      data: { name: "Brassware", slug: "brassware" },
    });

    // Presign returns server-minted UUID key
    const pre = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/media/presign",
      headers: { ...h.adminHeaders(), cookie },
      payload: { folder: "products", contentType: "image/webp", sizeBytes: 2048 },
    });
    expect(pre.statusCode).toBe(200);
    const webpKey = pre.json().data.objectKey as string;
    expect(webpKey).toMatch(/^products\/[0-9a-f-]{36}\.webp$/);

    // 1. Spoofed HTML/SVG uploaded under that key -> 400 INVALID_MEDIA_SIGNATURE + deleted from R2
    h.r2Client.putForTest(webpKey, Buffer.from("<svg onload=alert(1)></svg>"));
    const spoofRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/products",
      headers: { ...h.adminHeaders(), cookie },
      payload: {
        categoryId: cat.id,
        title: "Spoofed Vessel",
        slug: "spoofed-vessel",
        description: "Attempting SVG upload disguised as WebP.",
        imageKeys: [webpKey],
      },
    });
    expect(spoofRes.statusCode).toBe(400);
    expect(spoofRes.json().error).toBe("INVALID_MEDIA_SIGNATURE");
    expect(h.r2Client.objects.has(webpKey)).toBe(false);

    // 2. Oversized 6001x6001 PNG pixel-flood -> 400 INVALID_MEDIA_SIGNATURE + purged from R2
    const floodKey = "products/11111111-1111-4111-8111-111111111111.png";
    h.r2Client.putForTest(floodKey, makePngHeader(6001, 6001));
    const floodRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/products",
      headers: { ...h.adminHeaders(), cookie },
      payload: {
        categoryId: cat.id,
        title: "Pixel Flood",
        slug: "pixel-flood",
        description: "Oversized image bomb.",
        imageKeys: [floodKey],
      },
    });
    expect(floodRes.statusCode).toBe(400);
    expect(floodRes.json().error).toBe("INVALID_MEDIA_SIGNATURE");
    expect(h.r2Client.objects.has(floodKey)).toBe(false);

    // 3. Valid compound WebP + AVIF -> 201 Created
    const avifKey = "products/22222222-2222-4222-8222-222222222222.avif";
    h.r2Client.putForTest(webpKey, makeWebpVp8xHeader(1200, 900));
    h.r2Client.putForTest(avifKey, makeAvifHeader(1600, 1200));

    const validRes = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/products",
      headers: { ...h.adminHeaders(), cookie },
      payload: {
        categoryId: cat.id,
        title: "Hammered Brass Urn",
        slug: "hammered-brass-urn",
        description: "Hand-beaten solid brass ceremonial urn.",
        materialTags: ["brass", "hammered"],
        imageKeys: [webpKey, avifKey],
        isPublished: true,
      },
    });
    expect(validRes.statusCode).toBe(201);
    expect(validRes.headers.etag).toBeTruthy();
  });

  it("design_token_wcag_and_207_fallback enforces WCAG AA, If-Match 409, and 207 revalidation fallback", async () => {
    const { cookie } = await h.seedAdminSession();
    const theme = await h.ctx.prisma.themeSetting.create({
      data: {
        id: "ACTIVE_THEME",
        layoutStyle: "CLASSIC",
        headerVariant: "CENTERED",
        heroVariant: "EDITORIAL_SPLIT",
        tokensJson: {
          primaryColor: "#111111",
          secondaryColor: "#3F3F46",
          surfaceColor: "#FAFAFA",
          textColor: "#111111",
          mutedColor: "#52525B",
          borderColor: "#E4E4E7",
          accentColor: "#7C2D12",
          displayFont: "Playfair Display",
          bodyFont: "Inter",
          radiusScale: "SOFT",
          elevationStyle: "SUBTLE",
        },
      },
    });

    const getRes = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/admin/theme",
      headers: { ...h.adminHeaders(), cookie },
    });
    const etag = String(getRes.headers.etag);

    // 1. Failing WCAG contrast (#BBBBBB on #FAFAFA < 4.5:1) -> 400
    const badContrast = await h.ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/theme",
      headers: { ...h.adminHeaders(), cookie, "if-match": etag },
      payload: {
        layoutStyle: "MINIMAL",
        headerVariant: "MINIMAL",
        heroVariant: "TYPOGRAPHIC",
        tokensJson: {
          ...(theme.tokensJson as Record<string, string>),
          textColor: "#BBBBBB",
        },
      },
    });
    expect(badContrast.statusCode).toBe(400);

    // 2. Missing If-Match -> 400; Stale If-Match -> 409 STALE_DATA
    const noMatch = await h.ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/theme",
      headers: { ...h.adminHeaders(), cookie },
      payload: {
        layoutStyle: "MINIMAL",
        headerVariant: "MINIMAL",
        heroVariant: "TYPOGRAPHIC",
        tokensJson: theme.tokensJson,
      },
    });
    expect(noMatch.statusCode).toBe(400);

    const stale = await h.ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/theme",
      headers: { ...h.adminHeaders(), cookie, "if-match": '"2020-01-01T00:00:00.000Z"' },
      payload: {
        layoutStyle: "MINIMAL",
        headerVariant: "MINIMAL",
        heroVariant: "TYPOGRAPHIC",
        tokensJson: theme.tokensJson,
      },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toBe("STALE_DATA");

    // 3. Simulated edge revalidation outage -> 207 Multi-Status + DB updated
    h.revalidator.failNext = true;
    const partial = await h.ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/theme",
      headers: { ...h.adminHeaders(), cookie, "if-match": etag },
      payload: {
        layoutStyle: "GRID",
        headerVariant: "SPLIT",
        heroVariant: "FULL_BLEED",
        tokensJson: theme.tokensJson,
      },
    });
    expect(partial.statusCode).toBe(207);
    expect(partial.json().meta.cacheSync).toBe("FAILED");
    expect(partial.json().data.layoutStyle).toBe("GRID");
  });

  it("popup_crud_relative_cta_revalidate sanitizes bodyHtml, blocks /checkout & open redirects, and serves active campaigns", async () => {
    const { cookie } = await h.seedAdminSession();

    const basePopup = {
      name: "Winter Drop",
      archetype: "SPLIT_EDITORIAL_MODAL",
      motionPreset: "FADE_SCALE",
      headline: "Limited Handwoven Batch",
      bodyHtml: '<p style="color:red">Only 5 pieces. <a href="https://evil.com">Phish</a> <strong>Act fast</strong></p>',
      primaryCtaLabel: "Explore Drop",
      primaryCtaPath: "/products",
      styleTokensJson: {
        surfaceColor: "#FFFFFF",
        textColor: "#111111",
        accentColor: "#7C2D12",
        backdropBlur: "SUBTLE",
        radiusScale: "SOFT",
      },
      triggerRulesJson: { type: "LANDING" },
      targetRoutesJson: { include: ["/"], exclude: [] },
      audience: "ALL",
      frequencyCap: "ONCE_PER_SESSION",
      priority: 100,
      isActive: true,
    };

    // 1. Open-redirect CTA //evil.com -> 400
    const badCta = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/popups",
      headers: { ...h.adminHeaders(), cookie },
      payload: { ...basePopup, primaryCtaPath: "//evil.com" },
    });
    expect(badCta.statusCode).toBe(400);

    // 2. Targeting /checkout -> 400
    const badRoute = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/popups",
      headers: { ...h.adminHeaders(), cookie },
      payload: { ...basePopup, targetRoutesJson: { include: ["/checkout"], exclude: [] } },
    });
    expect(badRoute.statusCode).toBe(400);

    // 3. Valid create -> strips <a> & style="" via POPUP_SANITIZE_PROFILE, visible on public GET
    const created = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/popups",
      headers: { ...h.adminHeaders(), cookie },
      payload: basePopup,
    });
    expect(created.statusCode).toBe(201);
    const sanitized = created.json().data.bodyHtmlSanitized as string;
    expect(sanitized).not.toContain("<a");
    expect(sanitized).not.toContain("style=");
    expect(sanitized).toContain("<strong>Act fast</strong>");

    const pub = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/popups/active",
      headers: h.storefrontHeaders(),
    });
    expect(pub.statusCode).toBe(200);
    expect(pub.headers["cache-control"]).toContain("s-maxage=60");
    expect(pub.json().data).toHaveLength(1);
  });

  it("keyset cursor tie-breaking, GIN material filter, soft-delete slug reuse, and craftique_app DDL immunity", async () => {
    const { cookie } = await h.seedAdminSession();
    const cat = await h.ctx.prisma.category.create({
      data: { name: "Ceramics", slug: "ceramics" },
    });

    // Seed 3 published products sharing IDENTICAL price 500.00 to prove deterministic (price, id) tie-breaking
    for (const [slug, tags] of [
      ["vase-alpha", ["clay", "glazed"]],
      ["vase-beta", ["clay", "brass"]],
      ["vase-gamma", ["clay"]],
    ] as const) {
      const p = await h.ctx.prisma.product.create({
        data: {
          categoryId: cat.id,
          title: slug,
          slug,
          description: "Hand-thrown stoneware vessel.",
          materialTags: [...tags],
          handmadeSpecsJson: { origin: "Kanpur" },
          isPublished: true,
        },
      });
      await h.ctx.prisma.variant.create({
        data: { productId: p.id, sku: `SKU-${slug}`, label: "Standard", price: "500.00", inventoryCount: 2 },
      });
    }

    // Page 1 (limit=2, sort=price_asc)
    const p1 = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/products?sort=price_asc&limit=2",
      headers: h.storefrontHeaders(),
    });
    expect(p1.statusCode).toBe(200);
    expect(p1.json().data).toHaveLength(2);
    expect(p1.json().meta.hasMore).toBe(true);
    const cursor1 = p1.json().meta.nextCursor as string;

    // Sort-mismatch cursor -> 400
    const mismatch = await h.ctx.app.inject({
      method: "GET",
      url: `/v1/products?sort=newest&cursor=${cursor1}`,
      headers: h.storefrontHeaders(),
    });
    expect(mismatch.statusCode).toBe(400);

    // Page 2 -> exactly 1 remaining item, zero duplicates
    const p2 = await h.ctx.app.inject({
      method: "GET",
      url: `/v1/products?sort=price_asc&limit=2&cursor=${cursor1}`,
      headers: h.storefrontHeaders(),
    });
    expect(p2.statusCode).toBe(200);
    expect(p2.json().data).toHaveLength(1);
    expect(p2.json().meta.hasMore).toBe(false);
    const allIds = new Set([
      ...p1.json().data.map((x: { id: string }) => x.id),
      ...p2.json().data.map((x: { id: string }) => x.id),
    ]);
    expect(allIds.size).toBe(3);

    // GIN material filter
    const brassOnly = await h.ctx.app.inject({
      method: "GET",
      url: "/v1/products?material=brass",
      headers: h.storefrontHeaders(),
    });
    expect(brassOnly.statusCode).toBe(200);
    expect(brassOnly.json().data).toHaveLength(1);
    expect(brassOnly.json().data[0].slug).toBe("vase-beta");

    // Soft-delete slug reuse test
    const existingAlpha = await h.ctx.prisma.product.findFirstOrThrow({ where: { slug: "vase-alpha" } });
    const delRes = await h.ctx.app.inject({
      method: "DELETE",
      url: `/v1/admin/products/${existingAlpha.id}`,
      headers: {
        ...h.adminHeaders(),
        cookie,
        "if-match": `"${existingAlpha.updatedAt.toISOString()}"`,
      },
    });
    expect(delRes.statusCode).toBe(200);

    const recreate = await h.ctx.app.inject({
      method: "POST",
      url: "/v1/admin/products",
      headers: { ...h.adminHeaders(), cookie },
      payload: {
        categoryId: cat.id,
        title: "Vase Alpha Reborn",
        slug: "vase-alpha",
        description: "Reusing slug after soft delete.",
      },
    });
    expect(recreate.statusCode).toBe(201);

    // Prove runtime role craftique_app CANNOT disable AuditLog trigger
    await expect(
      h.ctx.prisma.$executeRaw`ALTER TABLE "AuditLog" DISABLE TRIGGER ALL`
    ).rejects.toThrow();
  });
});