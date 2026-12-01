"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, CreditCard, ShieldCheck, XCircle } from "lucide-react";
import { clientApi, formatInr } from "@/lib/api";
import { useCart } from "@/components/CartContext";
import { BloomLoader, MiniSpinner } from "@/components/BrandLoaders";
import { DemoNotice } from "@/components/DemoNotice";

function safeSameOriginPath(raw: string | null, fallback: string): string {
  if (!raw || typeof window === "undefined") return fallback;
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin !== window.location.origin) return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}

function DemoPayInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { refreshCart, showToast } = useCart();

  const session = params.get("session") ?? "";
  const gateway = params.get("gateway") === "RAZORPAY" ? "Razorpay (UPI / Cards)" : "Stripe Hosted Checkout";
  const ref = params.get("ref") ?? "";
  const amount = params.get("amount") ?? "0";
  const successUrl = params.get("successUrl");
  const cancelUrl = params.get("cancelUrl");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirmDemoPayment = async () => {
    if (!session) {
      setError("Missing payment session reference. Please return to checkout.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await clientApi<{ settled: boolean; orderNumber?: string | null; quoteId?: string | null }>(
        "/checkout/demo-confirm",
        {
          method: "POST",
          body: JSON.stringify({ gatewaySessionId: session }),
        }
      );
      await refreshCart();
      showToast("Simulated payment completed.");
      const fallback = res.data.orderNumber
        ? `/checkout/success?order=${encodeURIComponent(res.data.orderNumber)}`
        : res.data.quoteId
          ? `/account/quotes/${encodeURIComponent(res.data.quoteId)}`
          : "/checkout/success";
      router.replace(safeSameOriginPath(successUrl, fallback));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm simulated payment.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    router.replace(safeSameOriginPath(cancelUrl, "/checkout"));
  };

  if (!session) {
    return (
      <div className="cq-auth-shell cq-card cq-card--stitched" style={{ textAlign: "center", padding: 44 }}>
        <h1 className="cq-h2" style={{ marginBottom: 12 }}>
          No active payment session
        </h1>
        <p className="cq-small" style={{ marginBottom: 22 }}>
          Start from your basket or custom quote to open a simulated payment session.
        </p>
        <Link href="/checkout" className="cq-btn cq-btn--stitch">
          Back to Checkout
        </Link>
      </div>
    );
  }

  return (
    <div className="cq-auth-shell cq-card cq-card--stitched" style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <p className="cq-eyebrow" style={{ margin: 0 }}>
          Simulated Payment Gateway
        </p>
        <span className="cq-tag cq-tag--sage">{gateway}</span>
      </div>

      <h1 className="cq-h2">
        Confirm demo payment for <em>{formatInr(amount)}</em>
      </h1>

      <div
        style={{
          borderTop: "1px dashed var(--cq-stitch)",
          borderBottom: "1px dashed var(--cq-stitch)",
          padding: "14px 0",
          display: "grid",
          gap: 8,
        }}
      >
        {ref && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <span className="cq-small">Reference</span>
            <strong style={{ fontFamily: "var(--cq-mono)", fontSize: 13.5 }}>{ref}</strong>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span className="cq-small">Amount Due</span>
          <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.15rem" }}>
            {formatInr(amount)}
          </strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span className="cq-small">Mode</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
            <ShieldCheck size={15} />
            Sandbox Demo (No Charge)
          </span>
        </div>
      </div>

      <DemoNotice variant="payment" />

      {error && (
        <div className="cq-alert">
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <button
          type="button"
          className="cq-btn cq-btn--stitch"
          disabled={busy}
          onClick={() => void handleConfirmDemoPayment()}
          style={{ flex: "1 1 220px" }}
        >
          {busy ? <MiniSpinner dark /> : <CheckCircle2 size={16} />}
          <span>Simulate Successful Payment</span>
        </button>

        <button
          type="button"
          className="cq-btn cq-btn--soft"
          disabled={busy}
          onClick={handleCancel}
        >
          <XCircle size={15} />
          <span>Cancel &amp; Return</span>
        </button>
      </div>

      <p className="cq-small" style={{ margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
        <CreditCard size={14} />
        <span>No card or UPI credentials are collected on this simulated screen.</span>
      </p>
    </div>
  );
}

export default function DemoPayPage() {
  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <Suspense
          fallback={
            <div style={{ display: "grid", placeItems: "center", padding: "72px 0" }}>
              <BloomLoader label="Preparing simulated payment…" />
            </div>
          }
        >
          <DemoPayInner />
        </Suspense>
      </div>
    </section>
  );
}
