import { z } from "zod";
import {
  LAYOUT_STYLES,
  MOTION_PRESETS,
  ORDER_STATUSES,
  PAYMENT_GATEWAYS,
  POPUP_ARCHETYPES,
  POPUP_AUDIENCES,
  POPUP_FREQUENCY_CAPS,
  QUOTE_STATUSES,
  REFUND_REASONS,
  REVALIDATE_TAGS,
} from "../constants/enums.js";
import { meetsWcagTextAA, meetsWcagUiAA } from "../utils/wcag.js";

const ALLOWED_REFERENCE_HOSTS = new Set([
  "drive.google.com",
  "www.dropbox.com",
  "dropbox.com",
  "imgur.com",
  "i.imgur.com",
]);

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Must be a 6-digit hex color");

export const RelativeStorefrontPathSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^\/(?!\/)[^\s\\]*$/, "Must be a relative Storefront path starting with a single '/'");

export const InrDecimalSchema = z
  .string()
  .regex(/^\d{1,8}(?:\.\d{1,2})?$/, "Must be a valid positive INR decimal");

export const TaxRateSchema = z
  .string()
  .regex(/^\d{1,2}(?:\.\d{1,2})?$/, "Must be a valid tax rate percentage");

// 1. Custom Commission Request (ReDoS-free new URL() allowlist, zero files, zero credentials/ports)
export const CustomRequestSchema = z
  .object({
    referenceUrl: z
      .string()
      .max(2048)
      .refine((val) => {
        try {
          const parsed = new URL(val);
          return (
            parsed.protocol === "https:" &&
            parsed.username === "" &&
            parsed.password === "" &&
            parsed.port === "" &&
            ALLOWED_REFERENCE_HOSTS.has(parsed.hostname.toLowerCase())
          );
        } catch {
          return false;
        }
      }, "Must be an https:// URL from Google Drive, Dropbox, or Imgur with no credentials or custom port"),
    description: z.string().trim().min(10).max(2000),
    portfolioItemId: z.string().uuid().optional(),
    customerEmail: z.string().trim().toLowerCase().email().max(320).optional(),
    customerName: z.string().trim().min(2).max(120).optional(),
    turnstileToken: z.string().min(1),
    file: z.undefined(),
  })
  .strict();

export const CustomRequestUpdateSchema = z
  .object({
    referenceUrl: CustomRequestSchema.shape.referenceUrl,
    description: z.string().trim().min(10).max(2000),
  })
  .strict();

// 2. Unified Checkout Initiate (Server computes all INR prices & taxes)
export const ShippingAddressInputSchema = z
  .object({
    recipientName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(8).max(20),
    line1: z.string().trim().min(4).max(200),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    postalCode: z.string().trim().min(4).max(20),
    country: z.literal("IN").default("IN"),
  })
  .strict();

export const CheckoutInitiateSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("STANDARD_ORDER"),
      packagingOptionId: z.string().uuid().optional(),
      gateway: z.enum(PAYMENT_GATEWAYS).optional(),
      addressId: z.string().uuid().optional(),
      customerEmail: z.string().trim().toLowerCase().email().max(320).optional(),
      shippingAddress: ShippingAddressInputSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("QUOTE_DEPOSIT"),
      quoteId: z.string().uuid(),
      gateway: z.enum(PAYMENT_GATEWAYS).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("QUOTE_FINAL_BALANCE"),
      quoteId: z.string().uuid(),
      gateway: z.enum(PAYMENT_GATEWAYS).optional(),
    })
    .strict(),
]);

export const CheckoutLockReleaseSchema = z
  .object({
    kind: z.enum(["STANDARD_ORDER", "QUOTE_DEPOSIT", "QUOTE_FINAL_BALANCE"]),
    quoteId: z.string().uuid().optional(),
  })
  .strict();

// 3. Cart & Orders
export const CartItemAddSchema = z
  .object({
    variantId: z.string().uuid(),
    quantity: z.number().int().min(1).max(10),
  })
  .strict();

export const CartItemUpdateSchema = z
  .object({
    quantity: z.number().int().min(1).max(10),
  })
  .strict();

export const OrderLookupSchema = z
  .object({
    orderNumber: z.string().trim().regex(/^CRQ-ORD-\d{6}$/, "Invalid order number format"),
    accessToken: z.string().trim().min(32).max(128),
  })
  .strict();

export const CustomerAddressSchema = ShippingAddressInputSchema.extend({
  label: z.string().trim().min(1).max(40),
  isDefault: z.boolean().default(false),
}).strict();

// 4. Structured Store Design Settings (Zero raw CSS/HTML; WCAG 2.1 AA enforced)
export const ThemeSettingSchema = z
  .object({
    layoutStyle: z.enum(LAYOUT_STYLES),
    headerVariant: z.enum(["CENTERED", "SPLIT", "MINIMAL"]),
    heroVariant: z.enum(["FULL_BLEED", "EDITORIAL_SPLIT", "TYPOGRAPHIC"]),
    tokensJson: z
      .object({
        primaryColor: HexColorSchema,
        secondaryColor: HexColorSchema,
        surfaceColor: HexColorSchema,
        textColor: HexColorSchema,
        mutedColor: HexColorSchema,
        borderColor: HexColorSchema,
        accentColor: HexColorSchema,
        displayFont: z.enum(["Georgia", "Playfair Display", "Inter", "Roboto"]),
        bodyFont: z.enum(["Trebuchet MS", "Inter", "Roboto", "Playfair Display"]),
        radiusScale: z.enum(["SHARP", "SOFT", "PILL"]),
        elevationStyle: z.enum(["FLAT", "SUBTLE", "EDITORIAL"]),
      })
      .strict(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const { textColor, surfaceColor, primaryColor, accentColor } = data.tokensJson;
    if (!meetsWcagTextAA(textColor, surfaceColor)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tokensJson", "textColor"],
        message: "textColor on surfaceColor must meet WCAG 2.1 AA contrast (>= 4.5:1)",
      });
    }
    if (!meetsWcagUiAA(primaryColor, surfaceColor)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tokensJson", "primaryColor"],
        message: "primaryColor on surfaceColor must meet WCAG 2.1 AA UI contrast (>= 3.0:1)",
      });
    }
    if (!meetsWcagUiAA(accentColor, surfaceColor)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tokensJson", "accentColor"],
        message: "accentColor on surfaceColor must meet WCAG 2.1 AA UI contrast (>= 3.0:1)",
      });
    }
  });

// 5. Admin Creative Popup Campaign (Relative CTAs, checkout suppression, WCAG AA)
export const PopupCampaignSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    archetype: z.enum(POPUP_ARCHETYPES),
    motionPreset: z.enum(MOTION_PRESETS),
    headline: z.string().trim().min(3).max(140),
    bodyHtml: z.string().trim().min(1).max(1500),
    badgeText: z.string().trim().max(40).optional(),
    imageKey: z
      .string()
      .regex(/^popups\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|avif)$/i)
      .optional(),
    primaryCtaLabel: z.string().trim().min(1).max(50),
    primaryCtaPath: RelativeStorefrontPathSchema,
    secondaryCtaLabel: z.string().trim().min(1).max(50).optional(),
    secondaryCtaPath: RelativeStorefrontPathSchema.optional(),
    styleTokensJson: z
      .object({
        surfaceColor: HexColorSchema,
        textColor: HexColorSchema,
        accentColor: HexColorSchema,
        backdropBlur: z.enum(["NONE", "SUBTLE", "HEAVY"]),
        radiusScale: z.enum(["SHARP", "SOFT", "PILL"]),
      })
      .strict(),
    triggerRulesJson: z
      .object({
        type: z.enum(["LANDING", "DELAY_SECONDS", "SCROLL_PERCENT", "EXIT_INTENT"]),
        value: z.number().int().min(0).max(300).optional(),
        countdownTargetUtc: z.string().datetime().optional(),
        frequencyDays: z.number().int().min(1).max(90).optional(),
      })
      .strict(),
    targetRoutesJson: z
      .object({
        include: z.array(RelativeStorefrontPathSchema).min(1).max(20),
        exclude: z.array(RelativeStorefrontPathSchema).max(20).default([]),
      })
      .strict()
      .refine(
        (r) => r.include.every((p) => !p.startsWith("/checkout") && !p.startsWith("/payment")),
        "Popups cannot target /checkout or /payment routes"
      ),
    audience: z.enum(POPUP_AUDIENCES),
    frequencyCap: z.enum(POPUP_FREQUENCY_CAPS),
    priority: z.number().int().min(0).max(1000),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    isActive: z.boolean(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.startsAt && d.endsAt && new Date(d.endsAt) <= new Date(d.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endsAt"],
        message: "endsAt must be strictly after startsAt",
      });
    }
    if (d.frequencyCap === "ONCE_EVERY_N_DAYS" && !d.triggerRulesJson.frequencyDays) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["triggerRulesJson", "frequencyDays"],
        message: "frequencyDays is required when frequencyCap is ONCE_EVERY_N_DAYS",
      });
    }
    if (!meetsWcagTextAA(d.styleTokensJson.textColor, d.styleTokensJson.surfaceColor)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["styleTokensJson", "textColor"],
        message: "Popup textColor on surfaceColor must meet WCAG 2.1 AA contrast (>= 4.5:1)",
      });
    }
    if (!meetsWcagUiAA(d.styleTokensJson.accentColor, d.styleTokensJson.surfaceColor)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["styleTokensJson", "accentColor"],
        message: "Popup accentColor on surfaceColor must meet WCAG 2.1 AA UI contrast (>= 3.0:1)",
      });
    }
  });

// 6. Quotes, Refunds, R2 Presign, Pagination & Revalidation
export const QuoteCreateSchema = z
  .object({
    requestId: z.string().uuid(),
    subtotalAmount: InrDecimalSchema,
    taxRateLocked: TaxRateSchema,
    depositPct: z.number().int().min(10).max(100),
  })
  .strict();

export const QuoteReviseSchema = z
  .object({
    subtotalAmount: InrDecimalSchema,
    depositPct: z.number().int().min(10).max(100),
    reason: z.string().trim().min(5).max(1000),
  })
  .strict();

export const QuoteAcceptSchema = z
  .object({
    acceptedNonRefundableTerms: z.literal(true),
  })
  .strict();

export const QuoteRequestRevisionSchema = z
  .object({
    reason: z.string().trim().min(5).max(1000),
    requestedChanges: z.string().trim().max(1000).optional(),
  })
  .strict();

export const ManualRefundSchema = z
  .object({
    amount: InrDecimalSchema,
    reason: z.enum([REFUND_REASONS[2], REFUND_REASONS[3]]),
  })
  .strict();

export const MediaPresignSchema = z
  .object({
    folder: z.enum(["products", "portfolio", "popups"]),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
    sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024),
  })
  .strict();

export const CursorPaginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const ProductListQuerySchema = CursorPaginationQuerySchema.extend({
  category: z.string().trim().min(1).max(100).optional(),
  material: z.string().trim().min(1).max(60).optional(),
  sort: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
}).strict();

export const AdminOrderStatusUpdateSchema = z
  .object({
    status: z.enum(ORDER_STATUSES),
    trackingNumber: z.string().trim().min(3).max(120).optional(),
    carrierName: z.string().trim().min(2).max(80).optional(),
    disputeOverride: z.boolean().optional(),
  })
  .strict();

export const AdminQuoteStatusUpdateSchema = z
  .object({
    status: z.enum([QUOTE_STATUSES[4], QUOTE_STATUSES[6]]), // IN_PRODUCTION | COMPLETED
    trackingNumber: z.string().trim().min(3).max(120).optional(),
    carrierName: z.string().trim().min(2).max(80).optional(),
  })
  .strict();

export const RevalidatePayloadSchema = z
  .object({
    tags: z.array(z.enum(REVALIDATE_TAGS)).min(1).max(5),
  })
  .strict();