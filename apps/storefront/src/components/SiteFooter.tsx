import React from "react";
import Link from "next/link";
import { BrandLogo } from "./BrandLogo";

export function SiteFooter() {
  return (
    <footer className="cq-footer-brand">
      <div className="cq-wrap cq-footer-brand-in">
        <div className="cq-footer-brand-logo">
          <BrandLogo kind="lockup" theme="reversed" />
        </div>

        <div className="cq-stitch-rule" style={{ width: "min(100%, 520px)" }} aria-hidden="true">
          <i />
        </div>

        <p style={{ margin: 0, font: "italic 400 1.2rem/1.5 var(--cq-serif)", color: "#F6E3DE" }}>
          Handmade with heart.
        </p>

        <nav className="cq-footer-brand-links" aria-label="Footer links">
          <Link href="/products">Collection</Link>
          <Link href="/portfolio">Portfolio</Link>
          <Link href="/custom">Commissions</Link>
          <Link href="/track">Track Order</Link>
          <Link href="/cms/care-guide">Care Guide</Link>
          <Link href="/our-story">Our Story</Link>
          <Link href="/cms/policies">Shipping &amp; DPDP Privacy</Link>
        </nav>

        <small
          style={{
            font: "600 10px/1.6 var(--cq-sans)",
            letterSpacing: ".24em",
            textTransform: "uppercase",
            color: "#A98287",
          }}
        >
          Craftique &middot; Small-Batch Handmade Studio &middot; 2026
        </small>

        <a
          href="#top"
          className="cq-btn cq-btn--sm"
          style={{ borderColor: "#8B6B71", color: "#F6E3DE" }}
        >
          Back to top ↑
        </a>
      </div>
    </footer>
  );
}