"use client";

import React, { useState } from "react";
import { PackageSearch } from "lucide-react";
import { clientApi, formatInr } from "@/lib/api";
import type { GuestOrderLookupResult } from "@/lib/types";
import { MiniSpinner } from "@/components/BrandLoaders";

export default function TrackOrderPage() {
  const [orderNumber, setOrderNumber] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GuestOrderLookupResult | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await clientApi<GuestOrderLookupResult>("/orders/lookup", {
        method: "POST",
        body: JSON.stringify({
          orderNumber: orderNumber.trim().toUpperCase(),
          accessToken: accessToken.trim(),
        }),
      });
      setResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Order not found.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="cq-sec">
      <div className="cq-wrap" style={{ maxWidth: 640 }}>
        <div className="cq-card cq-card--stitched" style={{ display: "grid", gap: 22 }}>
          <div>
            <p className="cq-eyebrow">Guest Order Lookup</p>
            <h1 className="cq-h2" style={{ marginBottom: 8 }}>
              Follow your <em>parcel.</em>
            </h1>
            <p className="cq-small" style={{ margin: 0 }}>
              Enter the order number and private guest tracking code provided at checkout.
            </p>
          </div>

          <form onSubmit={handleLookup} style={{ display: "grid", gap: 14 }}>
            {error && (
              <div className="cq-alert">
                <span>{error}</span>
              </div>
            )}

            <div className="cq-field">
              <label htmlFor="trk-num" className="cq-label">
                Order Number
              </label>
              <input
                id="trk-num"
                type="text"
                required
                className="cq-input"
                placeholder="CRQ-ORD-000001"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
              />
            </div>

            <div className="cq-field">
              <label htmlFor="trk-tok" className="cq-label">
                Guest Tracking Token
              </label>
              <input
                id="trk-tok"
                type="password"
                required
                minLength={32}
                className="cq-input"
                placeholder="Paste your 43-character guest token"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
              />
            </div>

            <button type="submit" className="cq-btn cq-btn--stitch" disabled={loading}>
              {loading ? <MiniSpinner dark /> : <PackageSearch size={15} />}
              <span>Look Up Parcel</span>
            </button>
          </form>

          {result && (
            <div style={{ borderTop: "1.5px dashed var(--cq-stitch)", paddingTop: 20, display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.25rem" }}>
                  {result.orderNumber}
                </strong>
                <span className="cq-status cq-status--ok">{result.status.replace(/_/g, " ")}</span>
              </div>

              {result.trackingNumber && (
                <div className="cq-alert cq-alert--sage">
                  <span>
                    Carrier: <strong>{result.carrierName}</strong> &middot; Tracking:{" "}
                    <code style={{ fontFamily: "var(--cq-mono)" }}>{result.trackingNumber}</code>
                  </span>
                </div>
              )}

              <div style={{ display: "grid", gap: 6 }}>
                {result.items.map((item, idx) => (
                  <div key={idx} style={{ display: "flex", justifyContent: "space-between", fontSize: 14.5 }}>
                    <span>
                      {item.productTitleSnapshot} ({item.variantLabelSnapshot}) &times; {item.quantity}
                    </span>
                    <span>{formatInr(item.unitPriceSnapshot)}</span>
                  </div>
                ))}
              </div>

              <div className="cq-summary-total">
                <span>Total Paid</span>
                <span>{formatInr(result.totalAmount)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}