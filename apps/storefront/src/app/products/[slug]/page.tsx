import React from "react";
import { notFound } from "next/navigation";
import { ssrFetch } from "@/lib/api";
import type { StorefrontProduct } from "@/lib/types";
import { ProductDetailClient } from "@/components/ProductDetailClient";

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const res = await ssrFetch<StorefrontProduct>(
    `/products/${encodeURIComponent(slug)}`,
    ["products"]
  );

  if (!res?.data) {
    notFound();
  }

  return <ProductDetailClient product={res.data} />;
}