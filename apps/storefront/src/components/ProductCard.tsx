"use client";

import React from "react";
import Link from "next/link";
import { formatInr } from "@/lib/api";
import type { StorefrontProduct } from "@/lib/types";
import { BrandLogo } from "./BrandLogo";
import { useCart } from "./CartContext";
import { MiniSpinner } from "./BrandLoaders";

const CDN = process.env.NEXT_PUBLIC_CDN_BASE_URL ?? "https://cdn.craftique.com";

export function ProductCard({ product }: { product: StorefrontProduct }) {
  const { addToBasket, loading } = useCart();
  const primaryVariant = product.variants[0];
  const displayPrice = product.minPrice ?? primaryVariant?.price ?? "0";
  const inStock = product.variants.some((v) => v.inventoryCount > 0);
  const firstImage = product.imageKeys[0] ? `${CDN}/${product.imageKeys[0]}` : null;

  return (
    <article className="cq-card cq-card--lift cq-prod-card">
      <Link href={`/products/${product.slug}`} className="cq-prod-media">
        {firstImage ? (
          <img src={firstImage} alt={product.title} loading="lazy" />
        ) : (
          <div className="cq-prod-placeholder">
            <BrandLogo kind="mark" theme="color" />
          </div>
        )}
      </Link>

      <div className="cq-prod-body">
        <div className="cq-prod-meta">
          <span className="cq-tag cq-tag--sage">{product.category.name}</span>
          <span className="cq-prod-price">{formatInr(displayPrice)}</span>
        </div>

        <Link href={`/products/${product.slug}`}>
          <h3 className="cq-h3">{product.title}</h3>
        </Link>

        <p className="cq-small" style={{ margin: 0 }}>
          {product.description.length > 110
            ? `${product.description.slice(0, 108)}…`
            : product.description}
        </p>

        <div className="cq-prod-tags">
          {product.materialTags.slice(0, 3).map((tag) => (
            <span key={tag} className="cq-chip">
              {tag}
            </span>
          ))}
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", paddingTop: 10 }}>
          {primaryVariant && inStock ? (
            <button
              type="button"
              className="cq-btn cq-btn--stitch cq-btn--sm"
              style={{ flex: 1 }}
              disabled={loading}
              onClick={() => void addToBasket(primaryVariant.id, 1)}
            >
              {loading ? <MiniSpinner dark /> : null}
              <span>Add to basket</span>
            </button>
          ) : (
            <span className="cq-tag" style={{ flex: 1, justifyContent: "center" }}>
              Crafted &amp; Spoken For
            </span>
          )}
          <Link href={`/products/${product.slug}`} className="cq-btn cq-btn--soft cq-btn--sm">
            View
          </Link>
        </div>
      </div>
    </article>
  );
}