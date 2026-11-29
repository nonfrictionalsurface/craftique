"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { BloomLoader } from "@/components/BrandLoaders";

export default function ImpersonateExchangePage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    const code = params.get("code");

    if (hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }

    if (!code) {
      setError("Impersonation handoff code is missing or expired.");
      return;
    }

    (async () => {
      try {
        await clientApi("/auth/impersonate/exchange", {
          method: "POST",
          body: JSON.stringify({ code }),
        });
        router.replace("/account");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to start read-only support view.");
      }
    })();
  }, [router]);

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-auth-shell cq-card cq-card--stitched" style={{ textAlign: "center", padding: 48 }}>
          {error ? (
            <>
              <h1 className="cq-h2" style={{ marginBottom: 12 }}>
                Support Handoff Expired
              </h1>
              <p className="cq-small" style={{ marginBottom: 24 }}>
                {error}
              </p>
              <Link href="/" className="cq-btn cq-btn--soft">
                Return to Storefront
              </Link>
            </>
          ) : (
            <BloomLoader label="Opening read-only support view…" />
          )}
        </div>
      </div>
    </section>
  );
}