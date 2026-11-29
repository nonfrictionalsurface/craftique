import React from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { ssrFetch } from "@/lib/api";
import type { StorefrontCmsPage } from "@/lib/types";

export default async function CmsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  if (slug.toLowerCase() === "about") {
    permanentRedirect("/our-story");
  }

  const res = await ssrFetch<StorefrontCmsPage>(
    `/cms/${encodeURIComponent(slug)}`,
    ["cms"]
  );

  if (!res?.data) {
    notFound();
  }

  return (
    <section className="cq-sec">
      <div className="cq-wrap" style={{ maxWidth: 820 }}>
        <article className="cq-card cq-card--stitched" style={{ padding: "clamp(28px, 4vw, 52px)" }}>
          <p className="cq-eyebrow">Craftique Studio</p>
          <h1 className="cq-h2" style={{ marginBottom: 24 }}>
            {res.data.title}
          </h1>
          <div className="cq-stitch-rule" style={{ marginBottom: 28 }} aria-hidden="true">
            <i />
          </div>
          <div
            className="cq-prose"
            dangerouslySetInnerHTML={{ __html: res.data.bodyHtmlSanitized }}
          />
        </article>
      </div>
    </section>
  );
}