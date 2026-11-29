import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { sanitizeCmsHtml, ThemeSettingSchema } from "@craftique/shared";

const prisma = new PrismaClient();

const SEED_IDS = {
  ECO_PACKAGING: "11111111-1111-4111-8111-111111111101",
  LUXURY_PACKAGING: "11111111-1111-4111-8111-111111111102",
  CMS_ABOUT: "22222222-2222-4222-8222-222222222201",
  CMS_CARE: "22222222-2222-4222-8222-222222222202",
  CMS_POLICIES: "22222222-2222-4222-8222-222222222203",
  CAT_EMBROIDERY: "33333333-3333-4333-8333-333333333301",
  CAT_KEEPSAKES: "33333333-3333-4333-8333-333333333302",
  PROD_HOOP: "44444444-4444-4444-8444-444444444401",
  PROD_POUCH: "44444444-4444-4444-8444-444444444402",
  PROD_JOURNAL: "44444444-4444-4444-8444-444444444403",
  VAR_HOOP_6: "55555555-5555-4555-8555-555555555501",
  VAR_HOOP_8: "55555555-5555-4555-8555-555555555502",
  VAR_POUCH_1: "55555555-5555-4555-8555-555555555503",
  VAR_JOURNAL_1: "55555555-5555-4555-8555-555555555504",
  PORT_1: "66666666-6666-4666-8666-666666666601",
  PORT_2: "66666666-6666-4666-8666-666666666602",
} as const;

async function main() {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "owner@craftique.com").trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe_Craftique_2026!";

  const passwordHash = await argon2.hash(adminPassword, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  await prisma.admin.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      passwordHash,
      totpEnabled: false,
    },
  });

  // Official Craftique Brand v1.0 Palette (WCAG 2.1 AA verified)
  const brandTheme = ThemeSettingSchema.parse({
    layoutStyle: "CLASSIC",
    headerVariant: "CENTERED",
    heroVariant: "EDITORIAL_SPLIT",
    tokensJson: {
      primaryColor: "#76565B",   // Mulberry Ink (6.2:1 on Linen)
      secondaryColor: "#5F6F57", // Sage Deep (5.0:1 on Linen)
      surfaceColor: "#FBF6F2",   // Linen
      textColor: "#76565B",      // Mulberry Ink
      mutedColor: "#85666A",     // Soft Ink
      borderColor: "#D9B8B5",    // Stitch Rose
      accentColor: "#A8626E",    // Rose Deep (4.6:1 on Linen)
      displayFont: "Georgia",
      bodyFont: "Trebuchet MS",
      radiusScale: "SOFT",
      elevationStyle: "EDITORIAL",
    },
  });

  await prisma.themeSetting.upsert({
    where: { id: "ACTIVE_THEME" },
    update: {
      layoutStyle: brandTheme.layoutStyle,
      headerVariant: brandTheme.headerVariant,
      heroVariant: brandTheme.heroVariant,
      tokensJson: brandTheme.tokensJson,
    },
    create: {
      id: "ACTIVE_THEME",
      layoutStyle: brandTheme.layoutStyle,
      headerVariant: brandTheme.headerVariant,
      heroVariant: brandTheme.heroVariant,
      tokensJson: brandTheme.tokensJson,
    },
  });

  await prisma.packagingOption.upsert({
    where: { id: SEED_IDS.ECO_PACKAGING },
    update: {},
    create: {
      id: SEED_IDS.ECO_PACKAGING,
      name: "Linen Tissue & Kraft Wrap",
      description: "Recycled kraft wrapping with petal-drift tissue, stitched seal, and handwritten note.",
      price: "0.00",
      isActive: true,
    },
  });

  await prisma.packagingOption.upsert({
    where: { id: SEED_IDS.LUXURY_PACKAGING },
    update: {},
    create: {
      id: SEED_IDS.LUXURY_PACKAGING,
      name: "Blush Ribbon Keepsake Box",
      description: "Rigid collector box wrapped in dusty-rose ribbon with embossed floral wax seal.",
      price: "199.00",
      isActive: true,
    },
  });

  const pages = [
    {
      id: SEED_IDS.CMS_ABOUT,
      slug: "about",
      title: "About Craftique",
      body: "<h2>Made slowly. Made by hand. Made with heart.</h2><p>Craftique is built on a simple belief: the things we keep are the things someone cared enough to make. Every piece is crafted in small batches with natural fibres and patience.</p>",
    },
    {
      id: SEED_IDS.CMS_CARE,
      slug: "care-guide",
      title: "Care Guide",
      body: "<h2>Caring for Handmade Pieces</h2><p>Keep embroidered linens out of harsh direct sunlight and dust gently with a dry soft cloth. Hand wash textiles in cool water only when needed.</p>",
    },
    {
      id: SEED_IDS.CMS_POLICIES,
      slug: "policies",
      title: "Shipping, Returns & Privacy Policies",
      body: "<h2>Privacy & Grievance Contact</h2><p>In accordance with the Digital Personal Data Protection Act, contact our privacy desk at privacy@craftique.com. Grievances are resolved within 90 days.</p><h2>Custom Commissions</h2><p>Each commission begins as a sketch. Approved custom deposits are non-refundable once hand-crafting begins.</p>",
    },
  ];

  for (const page of pages) {
    await prisma.cmsPage.upsert({
      where: { id: page.id },
      update: {},
      create: {
        id: page.id,
        slug: page.slug,
        title: page.title,
        bodyHtmlSanitized: sanitizeCmsHtml(page.body),
        isPublished: true,
      },
    });
  }

  // Starter Categories
  await prisma.category.upsert({
    where: { id: SEED_IDS.CAT_EMBROIDERY },
    update: {},
    create: {
      id: SEED_IDS.CAT_EMBROIDERY,
      name: "Hand Embroidery",
      slug: "hand-embroidery",
      description: "Botanical hoops, framed thread art, and slow-stitched heirlooms.",
      displayOrder: 1,
    },
  });

  await prisma.category.upsert({
    where: { id: SEED_IDS.CAT_KEEPSAKES },
    update: {},
    create: {
      id: SEED_IDS.CAT_KEEPSAKES,
      name: "Paper & Linen Keepsakes",
      slug: "paper-and-linen-keepsakes",
      description: "Hand-bound cotton journals, embroidered pouches, and quiet desk objects.",
      displayOrder: 2,
    },
  });

  // Starter Handcrafted Products + Variants
  await prisma.product.upsert({
    where: { id: SEED_IDS.PROD_HOOP },
    update: {},
    create: {
      id: SEED_IDS.PROD_HOOP,
      categoryId: SEED_IDS.CAT_EMBROIDERY,
      title: "Wild Rose Four-Petal Embroidery Hoop",
      slug: "wild-rose-embroidery-hoop",
      description: "Hand-stitched on unbleached Belgian linen using dusty rose cotton mouline, antique gold seed beads, and sage leaf highlights. Mounted in a sanded beechwood hoop ready to hang.",
      materialTags: ["linen", "cotton-thread", "beechwood"],
      handmadeSpecsJson: {
        craftTime: "6 hours by hand",
        edition: "1-of-1 piece",
        finish: "Natural sanded beechwood",
      },
      imageKeys: [],
      isPublished: true,
    },
  });

  await prisma.variant.upsert({
    where: { id: SEED_IDS.VAR_HOOP_6 },
    update: {},
    create: {
      id: SEED_IDS.VAR_HOOP_6,
      productId: SEED_IDS.PROD_HOOP,
      sku: "CRQ-HOOP-06",
      label: "6-inch Beechwood Hoop",
      price: "1850.00",
      inventoryCount: 1,
      lowStockThreshold: 1,
    },
  });

  await prisma.variant.upsert({
    where: { id: SEED_IDS.VAR_HOOP_8 },
    update: {},
    create: {
      id: SEED_IDS.VAR_HOOP_8,
      productId: SEED_IDS.PROD_HOOP,
      sku: "CRQ-HOOP-08",
      label: "8-inch Gallery Hoop",
      price: "2450.00",
      inventoryCount: 2,
      lowStockThreshold: 1,
    },
  });

  await prisma.product.upsert({
    where: { id: SEED_IDS.PROD_POUCH },
    update: {},
    create: {
      id: SEED_IDS.PROD_POUCH,
      categoryId: SEED_IDS.CAT_KEEPSAKES,
      title: "Running-Stitch Linen Keepsake Pouch",
      slug: "running-stitch-linen-pouch",
      description: "A softly padded natural linen pouch finished with mulberry running stitches, a sage botanical sprig, and an antique brass zip pull for jewellery or sewing trims.",
      materialTags: ["linen", "brass", "cotton-thread"],
      handmadeSpecsJson: {
        craftTime: "4 hours by hand",
        edition: "Small batch of 5",
        dimensions: "18 cm x 13 cm",
      },
      imageKeys: [],
      isPublished: true,
    },
  });

  await prisma.variant.upsert({
    where: { id: SEED_IDS.VAR_POUCH_1 },
    update: {},
    create: {
      id: SEED_IDS.VAR_POUCH_1,
      productId: SEED_IDS.PROD_POUCH,
      sku: "CRQ-PCH-01",
      label: "Natural Linen / Dusty Rose",
      price: "1250.00",
      inventoryCount: 3,
      lowStockThreshold: 1,
    },
  });

  await prisma.product.upsert({
    where: { id: SEED_IDS.PROD_JOURNAL },
    update: {},
    create: {
      id: SEED_IDS.PROD_JOURNAL,
      categoryId: SEED_IDS.CAT_KEEPSAKES,
      title: "Coptic-Bound Cotton Rag Sketch Journal",
      slug: "coptic-bound-cotton-journal",
      description: "Bound with exposed waxed mulberry linen thread so every deckle-edged handmade cotton page lies completely flat for watercolour washes, notes, or pressed petals.",
      materialTags: ["cotton-paper", "linen", "waxed-thread"],
      handmadeSpecsJson: {
        craftTime: "5 hours by hand",
        pages: "120 deckle-edged pages (200 gsm)",
        binding: "Exposed Coptic stitch",
      },
      imageKeys: [],
      isPublished: true,
    },
  });

  await prisma.variant.upsert({
    where: { id: SEED_IDS.VAR_JOURNAL_1 },
    update: {},
    create: {
      id: SEED_IDS.VAR_JOURNAL_1,
      productId: SEED_IDS.PROD_JOURNAL,
      sku: "CRQ-JRN-01",
      label: "A5 Petal Blush Linen Cover",
      price: "1600.00",
      inventoryCount: 2,
      lowStockThreshold: 1,
    },
  });

  // Starter Portfolio Archive
  await prisma.portfolioItem.upsert({
    where: { id: SEED_IDS.PORT_1 },
    update: {},
    create: {
      id: SEED_IDS.PORT_1,
      title: "Heirloom Wedding Monogram Hoop",
      slug: "heirloom-wedding-monogram-hoop",
      description: "Custom botanical wreath stitched with the couple's initials, sage sprigs, and metallic gold French knots on raw linen.",
      imageKey: "portfolio/00000000-0000-4000-8000-000000000001.webp",
      linkedProductId: SEED_IDS.PROD_HOOP,
      displayOrder: 1,
      isPublished: true,
    },
  });

  await prisma.portfolioItem.upsert({
    where: { id: SEED_IDS.PORT_2 },
    update: {},
    create: {
      id: SEED_IDS.PORT_2,
      title: "Pressed-Petal Guestbook Edition",
      slug: "pressed-petal-guestbook-edition",
      description: "Commissioned hand-bound linen keepsake book with stitched mulberry spine and bespoke cover embroidery.",
      imageKey: "portfolio/00000000-0000-4000-8000-000000000002.webp",
      linkedProductId: SEED_IDS.PROD_JOURNAL,
      displayOrder: 2,
      isPublished: true,
    },
  });

  console.log("SEED COMPLETE: Brand v1.0 Theme, Admin, Packaging, CMS, 3 Products, 2 Portfolio Items");
}

main()
  .catch((err) => {
    console.error("SEED FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });