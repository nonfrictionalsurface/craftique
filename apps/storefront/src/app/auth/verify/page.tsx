"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { useCart } from "@/components/CartContext";
import { BloomLoader } from "@/components/BrandLoaders";

export default function MagicVerifyPage() {
  const router = useRouter();
  const { refreshCart } = useCart();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    const token = params.get("token");

    // Strip sensitive token from address bar immediately
    if (hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }

    if (!token) {
      setError("Sign-in token is missing or has already been used.");
      return;
    }

    (async () => {
      try {
        await clientApi("/auth/magic-link/verify", {
          method: "POST",
          body: JSON.stringify({ token }),
        });
        await refreshCart();
        router.replace("/account");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Magic link expired or invalid.");
      }
    })();
  }, [refreshCart, router]);

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-auth-shell cq-card cq-card--stitched" style={{ textAlign: "center", padding: 48 }}>
          {error ? (
            <>
              <h1 className="cq-h2" style={{ marginBottom: 12 }}>
                This thread came loose.
              </h1>
              <p className="cq-small" style={{ marginBottom: 24 }}>
                {error}
              </p>
              <Link href="/login" className="cq-btn cq-btn--stitch">
                Request a Fresh Link
              </Link>
            </>
          ) : (
            <BloomLoader label="Verifying your sign-in link…" />
          )}
        </div>
      </div>
    </section>
  );
}