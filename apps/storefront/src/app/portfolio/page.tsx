import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ssrFetch } from "@/lib/api";
import type { StorefrontPortfolioItem } from "@/lib/types";
import { BrandLogo } from "@/components/BrandLogo";

const CDN = process.env.NEXT_PUBLIC_CDN_BASE_URL ?? "https://cdn.craftique.com";

export default async function PortfolioPage() {
  const res = await ssrFetch<StorefrontPortfolioItem[]>("/portfolio", ["portfolio"]);
  const items = res?.data ?? [];

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-sec-head">
          <div>
            <p className="cq-eyebrow">Atelier Archive</p>
            <h1 className="cq-h2">
              Past pieces &amp; <em>heirloom</em> commissions.
            </h1>
          </div>
          <Link href="/custom" className="cq-btn cq-btn--stitch cq-btn--sm">
            <span>Request Similar Piece</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        {items.length === 0 ? (
          <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: 48 }}>
            <p className="cq-lead">Our archive gallery is being curated. Check back soon.</p>
          </div>
        ) : (
          <div className="cq-grid-2">
            {items.map((item) => (
              <article key={item.id} className="cq-card cq-card--lift cq-prod-card">
                <div className="cq-prod-media" style={{ aspectRatio: "16 / 10" }}>
                  {item.imageKey && !item.imageKey.includes("00000000") ? (
                    <img src={`${CDN}/${item.imageKey}`} alt={item.title} loading="lazy" />
                  ) : (
                    <div className="cq-prod-placeholder" style={{ width: "32%" }}>
                      <BrandLogo kind="mark" theme="color" />
                    </div>
                  )}
                </div>
                <div className="cq-prod-body">
                  <span className="cq-tag cq-tag--sage" style={{ alignSelf: "start" }}>
                    Atelier Commission
                  </span>
                  <h2 className="cq-h3">{item.title}</h2>
                  <p className="cq-small" style={{ margin: 0 }}>
                    {item.description}
                  </p>
                  <div style={{ paddingTop: 10 }}>
                    <Link
                      href={`/custom?portfolioItemId=${item.id}`}
                      className="cq-link-stitch"
                    >
                      Commission something inspired by this
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}