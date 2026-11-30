import React from "react";
import type { Metadata } from "next";
import "@/styles/craftique.css";
import "@/styles/commerce.css";
import "@/styles/experience.css";
import "@/styles/brand-motion.css";
import "@/styles/brand-hero-sections.css";
import "@/styles/our-story.css";
import { ssrFetch } from "@/lib/api";
import type { StorefrontTheme } from "@/lib/types";
import { ThemeProvider } from "@/components/ThemeContext";
import { CartProvider } from "@/components/CartContext";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ClientExperienceShell } from "@/components/ClientExperienceShell";
import { BackendWakeupGate } from "@/components/BackendWakeupGate";
import { ScrollStitchProgress } from "@/components/ScrollStitchProgress";
import { ScrollRevealObserver } from "@/components/ScrollRevealObserver";

import "@/styles/demo-notice.css";
import "@/styles/mobile-responsive.css";
import { DemoRouteNotice } from "@/components/DemoRouteNotice";

export const metadata: Metadata = {
  title: "Craftique — Handmade with heart",
  description:
    "Small-batch handcrafted pieces and bespoke commissions stitched slowly with natural fibres.",
};

const FONT_STACK: Record<string, string> = {
  Georgia: "Georgia, 'Times New Roman', serif",
  "Playfair Display": "Georgia, 'Times New Roman', serif",
  "Trebuchet MS": "'Trebuchet MS', 'Segoe UI', Arial, sans-serif",
  Inter: "'Trebuchet MS', 'Segoe UI', Arial, sans-serif",
  Roboto: "'Trebuchet MS', 'Segoe UI', Arial, sans-serif",
};

const RADIUS_SCALE: Record<string, string> = {
  SHARP: "8px",
  SOFT: "24px",
  PILL: "32px",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const themeRes = await ssrFetch<StorefrontTheme>("/theme", ["theme"]);
  const tokens = themeRes?.data?.tokensJson;

  const studioVars: React.CSSProperties = tokens
    ? ({
        "--cq-studio-surface": tokens.surfaceColor,
        "--cq-studio-text": tokens.textColor,
        "--cq-studio-primary": tokens.primaryColor,
        "--cq-studio-secondary": tokens.secondaryColor,
        "--cq-studio-accent": tokens.accentColor,
        "--cq-studio-muted": tokens.mutedColor,
        "--cq-studio-border": tokens.borderColor,
        "--cq-serif": FONT_STACK[tokens.displayFont] ?? FONT_STACK.Georgia,
        "--cq-sans": FONT_STACK[tokens.bodyFont] ?? FONT_STACK["Trebuchet MS"],
        "--cq-r": RADIUS_SCALE[tokens.radiusScale] ?? "24px",
      } as React.CSSProperties)
    : {};

  return (
    <html lang="en" suppressHydrationWarning style={studioVars}>
      <body>
        <ThemeProvider>
          <div className="cq-paper-grain" aria-hidden="true" />
          <BackendWakeupGate>
            <ScrollStitchProgress />
            <CartProvider>
              <ClientExperienceShell />
              <SiteHeader />
              <main className="cq-main">
                <DemoRouteNotice />
                {children}
              </main>
              <SiteFooter />
            </CartProvider>
            <ScrollRevealObserver />
          </BackendWakeupGate>
        </ThemeProvider>
      </body>
    </html>
  );
}