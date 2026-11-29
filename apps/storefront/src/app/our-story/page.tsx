import React from "react";
import type { Metadata } from "next";
import { ssrFetch } from "@/lib/api";
import type { StorefrontCmsPage } from "@/lib/types";
import { OurStoryClient } from "@/components/OurStoryClient";

export const metadata: Metadata = {
  title: "Our Story — Craftique",
  description:
    "The Craftique brand, our natural cotton tote bags, keepsake gift boxes, emblem anatomy, and handmade promise.",
};

export default async function OurStoryPage() {
  // Optional CMS editorial note — never 404s even if the backend is waking up
  const cmsRes = await ssrFetch<StorefrontCmsPage>("/cms/about", ["cms"]);

  return <OurStoryClient cmsHtml={cmsRes?.data?.bodyHtmlSanitized ?? null} />;
}