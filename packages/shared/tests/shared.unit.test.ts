import { describe, it, expect } from "vitest";
import {
  getContrastRatio,
  meetsWcagTextAA,
  meetsWcagUiAA,
  computeOrderFinancials,
  computeQuoteFinancials,
  sanitizePopupHtml,
  sanitizeCmsHtml,
  CheckoutInitiateSchema,
  PopupCampaignSchema,
  ThemeSettingSchema,
} from "../src/index.js";

describe("@craftique/shared — WCAG AA, DOMPurify, INR Math & Zod .strict()", () => {
  it("enforces exact WCAG 2.1 AA luminance boundaries (4.5:1 text, 3.0:1 UI)", () => {
    // #767676 on #FFFFFF = 4.54:1 (pass) vs #777777 on #FFFFFF = 4.48:1 (fail)
    expect(getContrastRatio("#767676", "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(meetsWcagTextAA("#767676", "#FFFFFF")).toBe(true);
    expect(getContrastRatio("#777777", "#FFFFFF")).toBeLessThan(4.5);
    expect(meetsWcagTextAA("#777777", "#FFFFFF")).toBe(false);

    // #949494 on #FFFFFF = 3.03:1 (pass) vs #959595 on #FFFFFF = 2.995:1 (fail)
    expect(getContrastRatio("#949494", "#FFFFFF")).toBeGreaterThanOrEqual(3.0);
    expect(meetsWcagUiAA("#949494", "#FFFFFF")).toBe(true);
    expect(getContrastRatio("#959595", "#FFFFFF")).toBeLessThan(3.0);
    expect(meetsWcagUiAA("#959595", "#FFFFFF")).toBe(false);

    // ThemeSettingSchema rejects failing UI contrast on primaryColor
    const badTheme = ThemeSettingSchema.safeParse({
      layoutStyle: "CLASSIC",
      headerVariant: "CENTERED",
      heroVariant: "EDITORIAL_SPLIT",
      tokensJson: {
        primaryColor: "#959595",
        secondaryColor: "#3F3F46",
        surfaceColor: "#FFFFFF",
        textColor: "#111111",
        mutedColor: "#52525B",
        borderColor: "#E4E4E7",
        accentColor: "#7C2D12",
        displayFont: "Playfair Display",
        bodyFont: "Inter",
        radiusScale: "SOFT",
        elevationStyle: "SUBTLE",
      },
    });
    expect(badTheme.success).toBe(false);
  });

  it("enforces split DOMPurify profiles (POPUP strips <a>/style/svg; CMS enforces noopener)", () => {
    const popupOut = sanitizePopupHtml(
      '<p style="color:red" data-x="1">Hello <a href="https://evil.com">click</a> <svg onload="alert(1)"></svg><strong>craft</strong></p>'
    );
    expect(popupOut).not.toContain("<a");
    expect(popupOut).not.toContain("style=");
    expect(popupOut).not.toContain("data-x=");
    expect(popupOut).not.toContain("<svg");
    expect(popupOut).toContain("<strong>craft</strong>");

    const cmsOut = sanitizeCmsHtml(
      '<h2>Guide</h2><p><a href="https://craftique.com/care">Care</a> <a href="javascript:alert(1)">Bad</a></p>'
    );
    expect(cmsOut).toContain('rel="noopener noreferrer"');
    expect(cmsOut).toContain('target="_blank"');
    expect(cmsOut).not.toContain("javascript:");
  });

  it("computes exact INR BigInt paisa math with zero floating-point drift", () => {
    const quote = computeQuoteFinancials({
      subtotalAmount: "999.99",
      taxRateLocked: "18.00",
      depositPct: 33,
    });
    expect(quote.subtotalAmount).toBe("999.99");
    expect(quote.taxAmount).toBe("180.00");
    expect(quote.totalAmount).toBe("1179.99");
    // depositAmount + balanceAmount === totalAmount (389.40 + 790.59 = 1179.99)
    expect(quote.depositAmount).toBe("389.40");
    expect(quote.balanceAmount).toBe("790.59");

    const order = computeOrderFinancials({
      items: [
        { unitPrice: "499.50", quantity: 2 },
        { unitPrice: "250.25", quantity: 1 },
      ],
      packagingPrice: "199.00",
      taxRateLocked: "18.00",
    });
    expect(order.subtotalAmount).toBe("1249.25");
    expect(order.packagingPrice).toBe("199.00");
    expect(order.taxAmount).toBe("260.69");
    expect(order.totalAmount).toBe("1708.94");
  });

  it("rejects client-supplied prices and open-redirect/checkout popup targets via Zod .strict()", () => {
    const tamperedCheckout = CheckoutInitiateSchema.safeParse({
      kind: "STANDARD_ORDER",
      totalAmount: "1.00",
    });
    expect(tamperedCheckout.success).toBe(false);

    const badPopup = PopupCampaignSchema.safeParse({
      name: "Promo",
      archetype: "FLOATING_CORNER_CARD",
      motionPreset: "SLIDE_UP",
      headline: "Special",
      bodyHtml: "<p>Hi</p>",
      primaryCtaLabel: "Go",
      primaryCtaPath: "https://evil.com",
      styleTokensJson: {
        surfaceColor: "#FFFFFF",
        textColor: "#111111",
        accentColor: "#111111",
        backdropBlur: "NONE",
        radiusScale: "SHARP",
      },
      triggerRulesJson: { type: "LANDING" },
      targetRoutesJson: { include: ["/checkout/confirm"], exclude: [] },
      audience: "ALL",
      frequencyCap: "ONCE_PER_SESSION",
      priority: 10,
      isActive: true,
    });
    expect(badPopup.success).toBe(false);
  });
});