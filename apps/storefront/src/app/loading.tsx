import React from "react";
import { BloomLoader, StitchLoader } from "@/components/BrandLoaders";

export default function StorefrontLoading() {
  return (
    <section className="cq-sec">
      <div
        className="cq-wrap"
        style={{
          minHeight: "52vh",
          display: "grid",
          placeItems: "center",
          alignContent: "center",
          gap: 20,
        }}
      >
        <BloomLoader size={108} label="Stitching it together…" />
        <StitchLoader width={220} />
      </div>
    </section>
  );
}