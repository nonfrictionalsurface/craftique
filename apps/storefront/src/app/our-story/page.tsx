import React, { Suspense } from "react";
import type { Metadata } from "next";
import { ssrFetch } from "@/lib/api";
import type { StorefrontCmsPage } from "@/lib/types";
import { OurStoryClient } from "@/components/OurStoryClient";

export const metadata: Metadata = {
  title: "Our Story \u2014 Craftique",
  description:
    "The Craftique brand, our natural cotton tote bags, keepsake gift boxes, emblem anatomy, and handmade promise.",
};

async function StoryCmsNote() {
  const cmsRes = await ssrFetch<StorefrontCmsPage>("/cms/about", ["cms"]);
  const html = cmsRes?.data?.bodyHtmlSanitized;
  if (!html) return null;
  return (
    <div className="cq-card cq-card--stitched" style={{ marginBottom: 32 }}>
      <div className="cq-prose" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

export default function OurStoryPage() {
  return (
    <OurStoryClient
      cmsSlot={
        <Suspense fallback={null}>
          <StoryCmsNote />
        </Suspense>
      }
    />
  );
}
