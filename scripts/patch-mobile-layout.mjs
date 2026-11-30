import fs from "node:fs";
import path from "node:path";

const root = path.resolve("apps/storefront/src");

const mobileCss = `/* ============================================================================
   Craftique Storefront — Mobile & Tablet Responsive Overrides
   Loaded last in layout.tsx so desktop stays intact while <=960px/<=720px/<=480px
   render cleanly without overflow or overlapping elements.
   ============================================================================ */

/* Prevent horizontal scroll leaks without breaking position: sticky */
html,
body {
  overflow-x: hidden;
  overflow-x: clip;
  max-width: 100%;
}

.cq-sec {
  overflow-x: clip;
}

.cq-grid-2 > *,
.cq-grid-3 > *,
.cq-grid-4 > *,
.cq-hero-grid > *,
.cq-anat > *,
.cq-footer-grid > *,
.cq-micro-grid > * {
  min-width: 0;
}

.cq-btn {
  max-width: 100%;
  text-align: center;
}

.cq-toast {
  max-width: calc(100vw - 24px);
}

/* Collapse desktop nav earlier so 5 links never collide with brand/actions */
@media (max-width: 960px) {
  .cq-nav {
    display: none;
  }
  .cq-mobile-toggle {
    display: inline-flex;
  }
}

/* Tablet & Phone Layout (<= 720px) */
@media (max-width: 720px) {
  .cq-header-in {
    min-height: 64px;
    gap: 10px;
  }

  .cq-header-actions {
    gap: 6px;
    flex-shrink: 0;
  }

  .cq-icon-btn {
    padding: 8px 10px;
    min-height: 38px;
    gap: 6px;
  }

  .cq-mobile-menu {
    max-height: calc(100svh - 64px);
    overflow-y: auto;
  }

  /* Reflow full-viewport hero into a flex column so meta never overlaps LogoReveal */
  .cq-brand-hero {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 20px;
    padding: 84px 16px 36px;
    min-height: 100svh;
  }

  .cq-brand-hero-stage {
    width: min(88vw, 380px);
    transform: none !important;
  }

  .cq-brand-hero-meta {
    position: relative;
    left: auto;
    right: auto;
    bottom: auto;
    width: 100%;
    max-width: 420px;
    padding: 0;
    gap: 12px;
  }

  .cq-brand-hero-s {
    font-size: 1rem;
    max-width: 30ch;
  }

  .cq-brand-hero-ctas {
    width: 100%;
  }

  .cq-brand-hero-ctas .cq-btn {
    flex: 1 1 160px;
  }

  .cq-scroll-cue i {
    height: 24px;
  }

  /* Equation card wrapping */
  .cq-eq {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .cq-eq-t {
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: clamp(1.9rem, 9vw, 2.8rem);
  }

  .cq-eq-op {
    padding-bottom: 0;
    line-height: 0.9;
  }

  .cq-sec-head {
    gap: 12px 18px;
    margin-bottom: 24px;
  }

  /* Our Story packaging & emblem anatomy mobile fixes */
  .cq-anat-list li:hover,
  .cq-anat-list li.is-on {
    transform: none;
  }

  .cq-app {
    min-height: 270px;
    padding: 28px 18px 46px;
    border-radius: 22px;
  }

  .cq-app--tag {
    padding-top: 68px;
  }

  .cq-giftbox {
    width: min(100%, 220px);
  }

  .cq-giftbox-seal {
    width: 84px;
    height: 84px;
  }

  /* Stack front/back parcel cards cleanly instead of overlapping rotated cards */
  .cq-bcards {
    height: auto;
    display: grid;
    gap: 16px;
    width: 100%;
    max-width: 360px;
  }

  .cq-bc {
    position: relative;
    left: auto;
    right: auto;
    top: auto;
    bottom: auto;
    width: 100%;
    transform: none !important;
  }

  .cq-bcards:hover .cq-bc--f,
  .cq-bcards:hover .cq-bc--b {
    transform: none !important;
  }

  .cq-bc-tx b {
    font-size: 15px;
  }

  .cq-bc-tx i {
    font-size: 7px;
    margin: 4px 0 6px;
  }

  .cq-bc-tx span {
    font-size: 9.5px;
    line-height: 1.45;
  }

  .cq-post-bar {
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px 10px;
    font-size: 8.5px;
  }

  /* Wakeup gate card safety on narrow viewports */
  .cq-wakeup {
    padding: 16px;
  }

  .cq-wakeup-card {
    width: min(100%, 440px);
    max-width: calc(100vw - 24px);
    padding: 26px 18px;
  }

  .cq-wakeup-card svg {
    max-width: 100%;
    height: auto;
  }
}

/* Compact Phones (<= 640px): hide "Basket" text label so header fits 320px-390px cleanly */
@media (max-width: 640px) {
  .cq-header-actions a[href="/checkout"] > span:not(.cq-badge-count) {
    display: none;
  }
}

/* Small Phones (<= 480px) */
@media (max-width: 480px) {
  .cq-wrap {
    padding: 0 14px;
  }

  .cq-sec {
    padding: 44px 0;
  }

  .cq-card {
    padding: 20px 16px;
    border-radius: 20px;
  }

  .cq-card--stitched::after {
    inset: 7px;
    border-radius: 13px;
  }

  .cq-nav-brand {
    gap: 7px;
  }

  .cq-nav-brand-mark {
    width: 28px;
    height: 28px;
  }

  .cq-nav-brand b {
    font-size: 18px;
  }

  .cq-icon-btn {
    padding: 7px 9px;
    min-height: 36px;
    gap: 5px;
  }

  .cq-h1 {
    font-size: clamp(1.95rem, 8.5vw, 2.5rem);
  }

  .cq-h2 {
    font-size: clamp(1.55rem, 7vw, 2rem);
  }

  .cq-hero-actions .cq-btn,
  .cq-brand-hero-ctas .cq-btn {
    width: 100%;
  }

  .cq-swatch-meta {
    padding: 10px 12px 12px;
  }

  .cq-demo-notice {
    padding: 12px 14px;
    gap: 10px;
  }

  .cq-footer-brand-links {
    gap: 10px 16px;
  }
}
`;

fs.writeFileSync(path.join(root, "styles/mobile-responsive.css"), mobileCss, "utf8");

const layoutPath = path.join(root, "app/layout.tsx");
let layoutSrc = fs.readFileSync(layoutPath, "utf8");
if (!layoutSrc.includes("mobile-responsive.css")) {
  layoutSrc = layoutSrc.replace(
    `import "@/styles/demo-notice.css";`,
    `import "@/styles/demo-notice.css";\nimport "@/styles/mobile-responsive.css";`
  );
  fs.writeFileSync(layoutPath, layoutSrc, "utf8");
}

console.log("Created styles/mobile-responsive.css and wired it into app/layout.tsx");