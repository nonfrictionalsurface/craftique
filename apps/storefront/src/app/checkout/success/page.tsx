import React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { order } = await searchParams;

  return (
    <section className="cq-sec">
      <div className="cq-wrap" style={{ maxWidth: 680 }}>
        <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: "48px 32px" }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: "50%",
              margin: "0 auto 18px",
              background: "var(--cq-sage-soft)",
              color: "var(--cq-sage-deep)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <CheckCircle2 size={28} strokeWidth={1.6} />
          </div>

          <p className="cq-eyebrow" style={{ justifyContent: "center" }}>
            Order Received
          </p>
          <h1 className="cq-h2" style={{ marginBottom: 14 }}>
            All stitched up!
          </h1>
          <p className="cq-lead" style={{ marginBottom: 24 }}>
            {order
              ? `Thank you for choosing something handmade. Order ${order} is confirmed as soon as payment settles.`
              : "Thank you for choosing something handmade. Your parcel confirmation is on its way."}
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
            <Link href="/track" className="cq-btn cq-btn--stitch">
              Track Order
            </Link>
            <Link href="/products" className="cq-btn cq-btn--soft">
              Back to Collection
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}