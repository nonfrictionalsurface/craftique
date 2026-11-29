import React from "react";
import { ssrFetch } from "@/lib/api";
import type { StorefrontPackagingOption } from "@/lib/types";
import { CheckoutClient } from "@/components/CheckoutClient";

export default async function CheckoutPage() {
  const pkgRes = await ssrFetch<StorefrontPackagingOption[]>(
    "/packaging-options",
    ["products"]
  );

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div style={{ marginBottom: 32 }}>
          <p className="cq-eyebrow">Basket &amp; Checkout</p>
          <h1 className="cq-h2">
            Tying up your <em>parcel.</em>
          </h1>
        </div>

        <CheckoutClient packagingOptions={pkgRes?.data ?? []} />
      </div>
    </section>
  );
}