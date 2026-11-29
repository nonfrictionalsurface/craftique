"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { clientApi } from "@/lib/api";
import type { StorefrontCategory, StorefrontProduct } from "@/lib/types";
import { ProductCard } from "./ProductCard";
import { BloomLoader, MiniSpinner } from "./BrandLoaders";

const MATERIAL_FILTERS = ["linen", "cotton-thread", "cotton-paper", "beechwood", "brass"];

interface CatalogClientProps {
  initialProducts: StorefrontProduct[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  categories: StorefrontCategory[];
  initialCategory: string;
  initialMaterial: string;
  initialSort: "newest" | "price_asc" | "price_desc";
}

export function CatalogClient({
  initialProducts,
  initialNextCursor,
  initialHasMore,
  categories,
  initialCategory,
  initialMaterial,
  initialSort,
}: CatalogClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [products, setProducts] = useState<StorefrontProduct[]>(initialProducts);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [category, setCategory] = useState(initialCategory);
  const [material, setMaterial] = useState(initialMaterial);
  const [sort, setSort] = useState<"newest" | "price_asc" | "price_desc">(initialSort);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildQuery = useCallback(
    (opts: { cat: string; mat: string; srt: string; cursor?: string | null }) => {
      const qs = new URLSearchParams();
      qs.set("limit", "12");
      qs.set("sort", opts.srt);
      if (opts.cat) qs.set("category", opts.cat);
      if (opts.mat) qs.set("material", opts.mat);
      if (opts.cursor) qs.set("cursor", opts.cursor);
      return qs.toString();
    },
    []
  );

  const fetchFiltered = useCallback(
    async (cat: string, mat: string, srt: "newest" | "price_asc" | "price_desc") => {
      setLoading(true);
      setError(null);
      try {
        const qs = buildQuery({ cat, mat, srt });
        const res = await clientApi<StorefrontProduct[]>(`/products?${qs}`);
        setProducts(res.data);
        setNextCursor(res.meta?.nextCursor ?? null);
        setHasMore(Boolean(res.meta?.hasMore));

        const urlQs = new URLSearchParams();
        if (cat) urlQs.set("category", cat);
        if (mat) urlQs.set("material", mat);
        if (srt !== "newest") urlQs.set("sort", srt);
        const target = urlQs.toString() ? `/products?${urlQs.toString()}` : "/products";
        router.replace(target, { scroll: false });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load pieces.");
      } finally {
        setLoading(false);
      }
    },
    [buildQuery, router]
  );

  // Sync if user navigates via header category links
  useEffect(() => {
    const urlCat = searchParams.get("category") ?? "";
    if (urlCat !== category) {
      setCategory(urlCat);
      void fetchFiltered(urlCat, material, sort);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const qs = buildQuery({ cat: category, mat: material, srt: sort, cursor: nextCursor });
      const res = await clientApi<StorefrontProduct[]>(`/products?${qs}`);
      setProducts((prev) => [...prev, ...res.data]);
      setNextCursor(res.meta?.nextCursor ?? null);
      setHasMore(Boolean(res.meta?.hasMore));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load more pieces.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <div className="cq-filter-bar">
        <div className="cq-filter-group" role="group" aria-label="Filter by category">
          <button
            type="button"
            className="cq-pill-btn"
            aria-pressed={category === ""}
            onClick={() => {
              setCategory("");
              void fetchFiltered("", material, sort);
            }}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className="cq-pill-btn"
              aria-pressed={category === cat.slug}
              onClick={() => {
                setCategory(cat.slug);
                void fetchFiltered(cat.slug, material, sort);
              }}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="cq-filter-group">
          <SlidersHorizontal size={15} style={{ color: "var(--cq-muted)" }} />
          <label htmlFor="cq-sort-select" className="cq-sr">
            Sort pieces
          </label>
          <select
            id="cq-sort-select"
            className="cq-select cq-select--inline"
            value={sort}
            onChange={(e) => {
              const nextSort = e.target.value as "newest" | "price_asc" | "price_desc";
              setSort(nextSort);
              void fetchFiltered(category, material, nextSort);
            }}
          >
            <option value="newest">Newest from Workbench</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* GIN Material Tag Filter Bar */}
      <div className="cq-filter-group" style={{ marginBottom: 28 }} role="group" aria-label="Filter by material">
        <span className="cq-label" style={{ marginRight: 6 }}>
          Material:
        </span>
        <button
          type="button"
          className="cq-pill-btn"
          aria-pressed={material === ""}
          onClick={() => {
            setMaterial("");
            void fetchFiltered(category, "", sort);
          }}
        >
          Any
        </button>
        {MATERIAL_FILTERS.map((mat) => (
          <button
            key={mat}
            type="button"
            className="cq-pill-btn"
            aria-pressed={material === mat}
            onClick={() => {
              const next = material === mat ? "" : mat;
              setMaterial(next);
              void fetchFiltered(category, next, sort);
            }}
          >
            {mat.replace(/-/g, " ")}
          </button>
        ))}
      </div>

      {error && (
        <div className="cq-alert" style={{ marginBottom: 24 }}>
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div style={{ padding: "64px 0", display: "grid", placeItems: "center" }}>
          <BloomLoader label="Gathering pieces from the workbench…" />
        </div>
      ) : products.length === 0 ? (
        <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: 48 }}>
          <h3 className="cq-h3" style={{ marginBottom: 8 }}>
            No pieces match that combination yet.
          </h3>
          <p className="cq-small" style={{ marginBottom: 20 }}>
            Try clearing a material filter or explore all handcrafted editions.
          </p>
          <button
            type="button"
            className="cq-btn cq-btn--soft cq-btn--sm"
            onClick={() => {
              setCategory("");
              setMaterial("");
              setSort("newest");
              void fetchFiltered("", "", "newest");
            }}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="cq-grid-3">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>

          {hasMore && nextCursor && (
            <div style={{ display: "grid", placeItems: "center", marginTop: 40 }}>
              <button
                type="button"
                className="cq-btn cq-btn--soft"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? <MiniSpinner /> : null}
                <span>Load More Pieces</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}