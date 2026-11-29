import React, { Suspense } from "react";
import { ssrFetch } from "@/lib/api";
import type { StorefrontCategory, StorefrontProduct } from "@/lib/types";
import { CatalogClient } from "@/components/CatalogClient";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; material?: string; sort?: string }>;
}) {
  const sp = await searchParams;
  const category = sp.category ?? "";
  const material = sp.material ?? "";
  const sort =
    sp.sort === "price_asc" || sp.sort === "price_desc" ? sp.sort : "newest";

  const qs = new URLSearchParams();
  qs.set("limit", "12");
  qs.set("sort", sort);
  if (category) qs.set("category", category);
  if (material) qs.set("material", material);

  const [productsRes, categoriesRes] = await Promise.all([
    ssrFetch<StorefrontProduct[]>(`/products?${qs.toString()}`, ["products"]),
    ssrFetch<StorefrontCategory[]>("/categories", ["products"]),
  ]);

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-sec-head" style={{ marginBottom: 32 }}>
          <div>
            <p className="cq-eyebrow">Small-Batch Collection</p>
            <h1 className="cq-h2">
              Handcrafted <em>pieces,</em> made one by one.
            </h1>
          </div>
          <p className="cq-small" style={{ maxWidth: "38ch", margin: 0 }}>
            Every edition is numbered or one-of-a-kind. Prices shown in INR; GST breakdown is locked
            transparently at checkout.
          </p>
        </div>

        <Suspense fallback={null}>
          <CatalogClient
            initialProducts={productsRes?.data ?? []}
            initialNextCursor={productsRes?.meta?.nextCursor ?? null}
            initialHasMore={Boolean(productsRes?.meta?.hasMore)}
            categories={categoriesRes?.data ?? []}
            initialCategory={category}
            initialMaterial={material}
            initialSort={sort}
          />
        </Suspense>
      </div>
    </section>
  );
}