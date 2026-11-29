"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Minus, Plus, ShieldCheck } from "lucide-react";
import { formatInr } from "@/lib/api";
import type { StorefrontProduct } from "@/lib/types";
import { BrandLogo } from "./BrandLogo";
import { useCart } from "./CartContext";
import { MiniSpinner } from "./BrandLoaders";

const CDN = process.env.NEXT_PUBLIC_CDN_BASE_URL ?? "https://cdn.craftique.com";

export function ProductDetailClient({ product }: { product: StorefrontProduct }) {
  const { addToBasket, loading } = useCart();
  const [selectedVariantId, setSelectedVariantId] = useState(product.variants[0]?.id ?? "");
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];

  const maxQty = Math.min(10, Math.max(1, selectedVariant?.inventoryCount ?? 1));
  const inStock = Boolean(selectedVariant && selectedVariant.inventoryCount > 0);
  const images = product.imageKeys.map((k) => `${CDN}/${k}`);
  const specEntries = Object.entries(product.handmadeSpecsJson ?? {});

  const handleAdd = async () => {
    if (!selectedVariant || !inStock) return;
    await addToBasket(selectedVariant.id, quantity);
    setAddedFeedback(true);
    setTimeout(() => setAddedFeedback(false), 1800);
  };

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div style={{ marginBottom: 24 }}>
          <Link
            href="/products"
            className="cq-small"
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
          >
            <ArrowLeft size={15} />
            <span>Back to Collection</span>
          </Link>
        </div>

        <div className="cq-pdp-grid">
          {/* Gallery */}
          <div>
            <div className="cq-pdp-stage">
              {images[activeImageIdx] ? (
                <img src={images[activeImageIdx]} alt={product.title} />
              ) : (
                <div style={{ width: "48%" }}>
                  <BrandLogo kind="stacked" theme="color" />
                </div>
              )}
            </div>

            {images.length > 1 && (
              <div className="cq-pdp-thumbs">
                {images.map((src, idx) => (
                  <button
                    key={src}
                    type="button"
                    className="cq-pdp-thumb"
                    aria-pressed={idx === activeImageIdx}
                    onClick={() => setActiveImageIdx(idx)}
                  >
                    <img src={src} alt={`${product.title} view ${idx + 1}`} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details & Variant Selector */}
          <div style={{ display: "grid", gap: 22 }}>
            <div>
              <span className="cq-tag cq-tag--sage" style={{ marginBottom: 14 }}>
                {product.category.name}
              </span>
              <h1 className="cq-h2" style={{ marginBottom: 12 }}>
                {product.title}
              </h1>
              {selectedVariant && (
                <p
                  style={{
                    margin: 0,
                    font: "400 1.85rem/1.1 var(--cq-serif)",
                    color: "var(--cq-deep)",
                  }}
                >
                  {formatInr(selectedVariant.price)}
                  <span
                    className="cq-small"
                    style={{ marginLeft: 10, fontFamily: "var(--cq-sans)" }}
                  >
                    + applicable GST at checkout
                  </span>
                </p>
              )}
            </div>

            <p style={{ margin: 0, lineHeight: 1.75 }}>{product.description}</p>

            {/* Material Tags */}
            {product.materialTags.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {product.materialTags.map((tag) => (
                  <Link key={tag} href={`/products?material=${tag}`} className="cq-chip">
                    {tag.replace(/-/g, " ")}
                  </Link>
                ))}
              </div>
            )}

            {/* Variants */}
            <div style={{ display: "grid", gap: 10 }}>
              <span className="cq-label">Select Edition / Size</span>
              <div className="cq-variant-list">
                {product.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className="cq-variant-opt"
                    aria-pressed={v.id === selectedVariant?.id}
                    onClick={() => {
                      setSelectedVariantId(v.id);
                      setQuantity(1);
                    }}
                  >
                    <div>
                      <div style={{ fontFamily: "var(--cq-serif)", fontSize: "1.05rem" }}>
                        {v.label}
                      </div>
                      <div className="cq-small" style={{ fontSize: 12.5 }}>
                        SKU: {v.sku} &middot;{" "}
                        {v.inventoryCount === 0
                          ? "Out of stock"
                          : v.inventoryCount === 1
                            ? "Only 1-of-1 piece left"
                            : `${v.inventoryCount} pieces available`}
                      </div>
                    </div>
                    <strong style={{ fontFamily: "var(--cq-serif)", fontWeight: 400 }}>
                      {formatInr(v.price)}
                    </strong>
                  </button>
                ))}
              </div>
            </div>

            {/* Quantity & Stitch CTA */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}>
              {inStock && maxQty > 1 && (
                <div className="cq-qty" aria-label="Quantity">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  >
                    <Minus size={14} />
                  </button>
                  <span>{quantity}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={quantity >= maxQty}
                    onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              )}

              <button
                type="button"
                className="cq-btn cq-btn--stitch"
                style={{ flex: 1, minWidth: 210 }}
                disabled={!inStock || loading}
                onClick={() => void handleAdd()}
              >
                {loading ? (
                  <MiniSpinner dark />
                ) : addedFeedback ? (
                  <Check size={16} />
                ) : null}
                <span>
                  {!inStock
                    ? "Spoken For"
                    : addedFeedback
                      ? "Added to Basket"
                      : "Add to Basket"}
                </span>
              </button>

              <Link href="/checkout" className="cq-btn cq-btn--soft">
                Go to Basket
              </Link>
            </div>

            <div className="cq-alert cq-alert--sage">
              <ShieldCheck size={18} style={{ flex: "none", marginTop: 2 }} />
              <span>
                10-minute exclusive reservation lock at checkout prevents double-selling on
                one-of-a-kind pieces.
              </span>
            </div>

            {/* Handcrafted Specifications */}
            {specEntries.length > 0 && (
              <div className="cq-card" style={{ padding: "20px 24px" }}>
                <span className="cq-label">Atelier Notes &amp; Specifications</span>
                <table className="cq-specs-table">
                  <tbody>
                    {specEntries.map(([key, val]) => (
                      <tr key={key}>
                        <th>{key.replace(/([A-Z])/g, " $1")}</th>
                        <td>{String(val)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}