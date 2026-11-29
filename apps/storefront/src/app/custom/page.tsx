import React from "react";
import { CustomCommissionForm } from "@/components/CustomCommissionForm";

export default async function CustomCommissionPage({
  searchParams,
}: {
  searchParams: Promise<{ portfolioItemId?: string }>;
}) {
  const { portfolioItemId } = await searchParams;

  return (
    <section className="cq-sec">
      <div className="cq-wrap" style={{ maxWidth: 780 }}>
        <div style={{ marginBottom: 32 }}>
          <p className="cq-eyebrow">Bespoke Atelier</p>
          <h1 className="cq-h2" style={{ marginBottom: 12 }}>
            Commission something <em>made just for you.</em>
          </h1>
          <p className="cq-lead">
            Every custom piece starts with a conversation and a fixed, GST-locked quote. You only
            pay a staged deposit once you&rsquo;ve reviewed and accepted the terms.
          </p>
        </div>

        <CustomCommissionForm portfolioItemId={portfolioItemId} />
      </div>
    </section>
  );
}