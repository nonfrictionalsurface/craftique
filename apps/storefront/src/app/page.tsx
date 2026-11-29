import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ssrFetch } from "@/lib/api";
import type {
  StorefrontCategory,
  StorefrontPortfolioItem,
  StorefrontProduct,
} from "@/lib/types";
import { StorefrontHero } from "@/components/StorefrontHero";
import { ProductCard } from "@/components/ProductCard";

const BRAND_PILLARS = [
  {
    title: "Handmade",
    copy: "Every piece passes through human hands. We celebrate the small imperfections that prove it.",
    svg: (
      <svg viewBox="60 112 100 100" aria-hidden="true">
        <path
          d="M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160"
          fill="none"
          stroke="#76565B"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d="M91 169 C76 179 68 190 67 202"
          fill="none"
          stroke="#76565B"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    title: "Heartfelt",
    copy: "We make things to be given, kept and remembered. Warmth always comes before polish.",
    svg: (
      <svg viewBox="70 36 66 78" aria-hidden="true">
        <path
          d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z"
          fill="#F2D9D9"
          stroke="#C98791"
          strokeWidth="5"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: "Timeless",
    copy: "Soft colours, classic serifs and an unhurried pace. Nothing trendy that will date.",
    svg: (
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          stroke="#C7A16E"
          strokeWidth="5"
          strokeDasharray=".1 8.8"
          strokeLinecap="round"
        />
        <circle cx="50" cy="50" r="6" fill="#C7A16E" stroke="#A98055" strokeWidth="2" />
      </svg>
    ),
  },
  {
    title: "Gentle",
    copy: "Quiet confidence over loud promotion. We invite; we never shout.",
    svg: (
      <svg viewBox="44 140 44 36" aria-hidden="true">
        <path
          d="M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z"
          fill="#DCE4D7"
          stroke="#8D9B83"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <path
          d="M56 164 C64 163 70 161 77 158"
          fill="none"
          stroke="#8D9B83"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
];

const STUDIO_NOTES = [
  {
    label: "Small-batch promise",
    quote: "Each piece is a little different — that's the charm.",
  },
  {
    label: "Unhurried dispatch",
    quote: "It takes us a few days. Good things do.",
  },
  {
    label: "In every parcel",
    quote: "Thank you for choosing something handmade. It was made for you.",
  },
];

export default async function HomePage() {
  const [productsRes, categoriesRes, portfolioRes] = await Promise.all([
    ssrFetch<StorefrontProduct[]>("/products?limit=6&sort=newest", ["products"]),
    ssrFetch<StorefrontCategory[]>("/categories", ["products"]),
    ssrFetch<StorefrontPortfolioItem[]>("/portfolio", ["portfolio"]),
  ]);

  const products = productsRes?.data ?? [];
  const categories = categoriesRes?.data ?? [];
  const portfolio = (portfolioRes?.data ?? []).slice(0, 2);

  return (
    <>
      {/* Full-Viewport 100svh Craftique Brand Logo Reveal Hero */}
      <StorefrontHero productCount={products.length} />

      {/* 01 — COLLECTION (Blush Wash) */}
      <section className="cq-sec cq-sec--blush" id="collection" aria-labelledby="h-collection">
        <div className="cq-wrap">
          <div className="cq-sec-head cq-rv">
            <div>
              <p className="cq-eyebrow cq-eyebrow--numbered">
                <span className="cq-eyebrow-num">01</span>Collection
              </p>
              <h2 id="h-collection" className="cq-h2">
                Small things, <em>stitched</em> slowly.
              </h2>
            </div>
            <Link href="/products" className="cq-link-stitch">
              Browse all pieces
            </Link>
          </div>

          {categories.length > 0 && (
            <div className="cq-rv" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 28 }}>
              {categories.map((cat) => (
                <Link key={cat.id} href={`/products?category=${cat.slug}`} className="cq-tag">
                  {cat.name}
                </Link>
              ))}
            </div>
          )}

          {products.length > 0 ? (
            <div className="cq-grid-3">
              {products.map((product, idx) => (
                <div key={product.id} className="cq-rv" style={{ "--rd": idx % 3 } as React.CSSProperties}>
                  <ProductCard product={product} />
                </div>
              ))}
            </div>
          ) : (
            <div className="cq-card cq-card--stitched cq-rv" style={{ textAlign: "center", padding: 48 }}>
              <p className="cq-lead">
                Our workbench is currently between batches. Commission a bespoke piece or check back soon.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 02 — ESSENCE (Warm Linen — Exact 4 Brand Pillars + Craft + -ique Equation) */}
      <section className="cq-sec" id="essence" aria-labelledby="h-essence">
        <div className="cq-wrap">
          <header className="cq-rv" style={{ maxWidth: 820, marginBottom: "clamp(32px, 5vw, 56px)" }}>
            <p className="cq-eyebrow cq-eyebrow--numbered">
              <span className="cq-eyebrow-num">02</span>Essence
            </p>
            <h2 id="h-essence" className="cq-h2">
              Made slowly. Made by hand. Made with <em>heart.</em>
            </h2>
            <p className="cq-lead" style={{ marginTop: 22 }}>
              Craftique is a handmade brand built on a simple belief: the things we keep are the
              things someone cared enough to make. Our name pairs <em>craft</em> with the old-world{" "}
              <em>-ique</em> of boutique and antique — pieces made today, meant to be treasured for years.
            </p>
          </header>

          <div className="cq-grid-4">
            {BRAND_PILLARS.map((item, i) => (
              <article
                key={item.title}
                className="cq-card cq-pillar-card cq-rv"
                style={{ "--rd": i } as React.CSSProperties}
              >
                <div className="cq-pillar-ic">{item.svg}</div>
                <h3 className="cq-h3" style={{ marginBottom: 8 }}>
                  {item.title}
                </h3>
                <p className="cq-small" style={{ margin: 0, fontSize: 15 }}>
                  {item.copy}
                </p>
              </article>
            ))}
          </div>

          <div className="cq-card cq-card--stitched cq-name-card cq-rv">
            <div className="cq-eq" aria-label="Craft plus ique equals Craftique">
              <div className="cq-eq-t">
                Craft<span className="cq-eq-c">the work of hands</span>
              </div>
              <div className="cq-eq-op" aria-hidden="true">+</div>
              <div className="cq-eq-t">
                <i>-ique</i>
                <span className="cq-eq-c">the old-world ending of boutique &amp; antique</span>
              </div>
              <div className="cq-eq-op" aria-hidden="true">=</div>
              <div className="cq-eq-t">
                Craftique<span className="cq-eq-c">a name for things made to be kept</span>
              </div>
            </div>
            <div className="cq-tagline-big">
              <q>Handmade with heart.</q>
              <span className="cq-small" style={{ maxWidth: "34em" }}>
                Our promise in three words — and the reason every Craftique piece carries a little
                thread, a little leaf and a little gold.
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 03 — COMMISSIONS & PORTFOLIO (Sage Wash) */}
      <section className="cq-sec cq-sec--sage" id="commissions" aria-labelledby="h-commissions">
        <div className="cq-wrap">
          <div className="cq-sec-head cq-rv">
            <div>
              <p className="cq-eyebrow cq-eyebrow--numbered">
                <span className="cq-eyebrow-num">03</span>Commissions
              </p>
              <h2 id="h-commissions" className="cq-h2">
                Made by hand, <em>just for you.</em>
              </h2>
            </div>
            <Link href="/portfolio" className="cq-link-stitch">
              View atelier portfolio
            </Link>
          </div>

          <div className="cq-grid-2">
            <div className="cq-card cq-card--stitched cq-rv" style={{ display: "grid", gap: 18, alignContent: "center" }}>
              <span className="cq-tag" style={{ justifySelf: "start" }}>
                Bespoke Request
              </span>
              <h3 className="cq-h2" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.1rem)" }}>
                Have a keepsake in mind?
              </h3>
              <p className="cq-small" style={{ margin: 0 }}>
                Send your inspiration link along with dimensions and colours. We prepare a transparent,
                tax-locked quote with a staged deposit before crafting begins.
              </p>
              <div>
                <Link href="/custom" className="cq-btn cq-btn--stitch">
                  <span>Start a Commission</span>
                  <ArrowRight size={15} />
                </Link>
              </div>
            </div>

            <div style={{ display: "grid", gap: 18 }}>
              {portfolio.map((item, idx) => (
                <article
                  key={item.id}
                  className="cq-card cq-card--lift cq-rv"
                  style={{ "--rd": idx + 1 } as React.CSSProperties}
                >
                  <span className="cq-tag cq-tag--sage" style={{ marginBottom: 10 }}>
                    Atelier Archive
                  </span>
                  <h3 className="cq-h3" style={{ marginBottom: 6 }}>
                    {item.title}
                  </h3>
                  <p className="cq-small" style={{ margin: 0 }}>
                    {item.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 04 — VOICE & STUDIO NOTE (Mulberry Deep) */}
      <section className="cq-sec cq-sec--deep" id="promise" aria-labelledby="h-promise">
        <div className="cq-wrap">
          <header className="cq-rv" style={{ maxWidth: 780, marginBottom: "clamp(32px, 5vw, 52px)" }}>
            <p className="cq-eyebrow cq-eyebrow--numbered">
              <span className="cq-eyebrow-num">04</span>From our workbench
            </p>
            <h2 id="h-promise" className="cq-h2">
              Like a handwritten note in the <em>parcel.</em>
            </h2>
            <p className="cq-lead" style={{ marginTop: 20 }}>
              Every piece is wrapped in petal tissue, sealed by hand, and backed by transparent
              tracking from our studio table to your door.
            </p>
          </header>

          <div className="cq-micro-grid">
            {STUDIO_NOTES.map((note, idx) => (
              <div
                key={note.label}
                className="cq-micro-card cq-rv"
                style={{ "--rd": idx } as React.CSSProperties}
              >
                <span className="cq-micro-w">{note.label}</span>
                <p>&ldquo;{note.quote}&rdquo;</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}