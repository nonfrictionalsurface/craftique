"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, ExternalLink, FileDown } from "lucide-react";
import { ApiError, clientApi, downloadAuthorizedPdf, formatInr } from "@/lib/api";
import type { CustomerQuote, QuoteCheckoutInitiateResponse } from "@/lib/types";
import { useCart } from "@/components/CartContext";
import { BloomLoader, MiniSpinner } from "@/components/BrandLoaders";

export default function QuoteDetailPage() {
  const params = useParams<{ id: string }>();
  const { showToast } = useCart();

  const [quote, setQuote] = useState<CustomerQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [revisionReason, setRevisionReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [paymentLink, setPaymentLink] = useState<QuoteCheckoutInitiateResponse | null>(null);

  const loadQuote = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthorized(false);
    try {
      const res = await clientApi<CustomerQuote>(`/quotes/${params.id}`);
      setQuote(res.data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUnauthorized(true);
      }
      setError(err instanceof Error ? err.message : "Quote not found.");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void loadQuote();
  }, [loadQuote]);

  const handleAccept = async () => {
    if (!agreedTerms || !quote) return;
    setBusy(true);
    try {
      await clientApi(`/quotes/${quote.id}/accept`, {
        method: "POST",
        body: JSON.stringify({ acceptedNonRefundableTerms: true }),
      });
      showToast("Quote accepted. You may now pay the deposit.");
      await loadQuote();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not accept quote.");
    } finally {
      setBusy(false);
    }
  };

  const handleRequestRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote || revisionReason.trim().length < 5) return;
    setBusy(true);
    try {
      await clientApi(`/quotes/${quote.id}/request-revision`, {
        method: "POST",
        body: JSON.stringify({ reason: revisionReason.trim() }),
      });
      setRevisionReason("");
      showToast("Revision request sent to our studio.");
      await loadQuote();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not request revision.");
    } finally {
      setBusy(false);
    }
  };

  const handlePayPhase = async (kind: "QUOTE_DEPOSIT" | "QUOTE_FINAL_BALANCE") => {
    if (!quote) return;
    setBusy(true);
    try {
      const res = await clientApi<QuoteCheckoutInitiateResponse>("/checkout/initiate", {
        method: "POST",
        idempotencyKey: crypto.randomUUID(),
        body: JSON.stringify({ kind, quoteId: quote.id }),
      });
      setPaymentLink(res.data);
      showToast("Payment session created.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not start quote payment.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <section className="cq-sec">
        <div className="cq-wrap" style={{ display: "grid", placeItems: "center", padding: 72 }}>
          <BloomLoader label="Loading your bespoke quote…" />
        </div>
      </section>
    );
  }

  if (error || !quote) {
    return (
      <section className="cq-sec">
        <div className="cq-wrap" style={{ maxWidth: 600 }}>
          <div className="cq-card" style={{ textAlign: "center", padding: 44 }}>
            <h1 className="cq-h2" style={{ marginBottom: 12 }}>
              {unauthorized ? "Sign in to view this quote" : "Quote Unavailable"}
            </h1>
            <p className="cq-small" style={{ marginBottom: 20 }}>
              {unauthorized
                ? "Please sign in with the email used for your commission request."
                : error ?? "Could not find this commission quote."}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              {unauthorized ? (
                <Link href="/login" className="cq-btn cq-btn--stitch">
                  Sign In
                </Link>
              ) : (
                <Link href="/account" className="cq-btn cq-btn--soft">
                  Back to Account
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="cq-sec">
      <div className="cq-wrap" style={{ maxWidth: 820 }}>
        <div style={{ marginBottom: 20 }}>
          <Link href="/account" className="cq-small" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ArrowLeft size={15} />
            <span>Back to Account</span>
          </Link>
        </div>

        <div className="cq-card cq-card--stitched" style={{ display: "grid", gap: 22 }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
            <div>
              <p className="cq-eyebrow" style={{ marginBottom: 8 }}>
                Bespoke Commission Quote
              </p>
              <h1 className="cq-h2">{quote.quoteNumber}</h1>
            </div>
            <span className="cq-status cq-status--ok">{quote.status.replace(/_/g, " ")}</span>
          </div>

          <div style={{ borderTop: "1px dashed var(--cq-stitch)", borderBottom: "1px dashed var(--cq-stitch)", padding: "14px 0" }}>
            <div className="cq-summary-line">
              <span className="cq-small">Craftsmanship Subtotal</span>
              <span>{formatInr(quote.subtotalAmount)}</span>
            </div>
            <div className="cq-summary-line">
              <span className="cq-small">Locked GST Rate ({quote.taxRateLocked}%)</span>
              <span>{formatInr(quote.taxAmount)}</span>
            </div>
            <div className="cq-summary-total">
              <span>Total Quote (INR)</span>
              <span>{formatInr(quote.totalAmount)}</span>
            </div>
            <div className="cq-summary-line" style={{ marginTop: 10 }}>
              <span className="cq-small">Deposit ({quote.depositPct}%)</span>
              <strong>{formatInr(quote.depositAmount)}</strong>
            </div>
            <div className="cq-summary-line">
              <span className="cq-small">Final Balance Before Dispatch</span>
              <strong>{formatInr(quote.balanceAmount)}</strong>
            </div>
          </div>

          {/* Action 1: Accept Terms or Request Revision when QUOTED */}
          {quote.status === "QUOTED" && (
            <div style={{ display: "grid", gap: 18 }}>
              <label style={{ display: "flex", gap: 12, alignItems: "flex-start", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={agreedTerms}
                  onChange={(e) => setAgreedTerms(e.target.checked)}
                  style={{ marginTop: 4 }}
                />
                <span className="cq-small">
                  I agree that custom commission deposits are <strong>non-refundable</strong> once
                  crafting begins, and accept the locked GST breakdown above.
                </span>
              </label>

              <div>
                <button
                  type="button"
                  className="cq-btn cq-btn--stitch"
                  disabled={!agreedTerms || busy}
                  onClick={() => void handleAccept()}
                >
                  {busy ? <MiniSpinner dark /> : <CheckCircle2 size={15} />}
                  <span>Accept Terms &amp; Lock Quote</span>
                </button>
              </div>

              <form onSubmit={handleRequestRevision} style={{ display: "grid", gap: 10, paddingTop: 12, borderTop: "1px dashed var(--cq-stitch)" }}>
                <label className="cq-label">Need an adjustment before accepting?</label>
                <textarea
                  rows={2}
                  className="cq-textarea"
                  placeholder="Describe what you'd like adjusted in sizing, materials, or timeline…"
                  value={revisionReason}
                  onChange={(e) => setRevisionReason(e.target.value)}
                />
                <div>
                  <button
                    type="submit"
                    className="cq-btn cq-btn--soft cq-btn--sm"
                    disabled={busy || revisionReason.trim().length < 5}
                  >
                    Request Quote Revision
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Action 2: Pay Deposit when ACCEPTED */}
          {quote.status === "ACCEPTED" && (
            <div>
              <button
                type="button"
                className="cq-btn cq-btn--stitch"
                disabled={busy}
                onClick={() => void handlePayPhase("QUOTE_DEPOSIT")}
              >
                {busy ? <MiniSpinner dark /> : null}
                <span>Pay {quote.depositPct}% Deposit ({formatInr(quote.depositAmount)})</span>
              </button>
            </div>
          )}

          {/* Action 3: Pay Final Balance when FINAL_PAYMENT_PENDING */}
          {quote.status === "FINAL_PAYMENT_PENDING" && (
            <div>
              <button
                type="button"
                className="cq-btn cq-btn--stitch"
                disabled={busy}
                onClick={() => void handlePayPhase("QUOTE_FINAL_BALANCE")}
              >
                {busy ? <MiniSpinner dark /> : null}
                <span>Pay Final Balance ({formatInr(quote.balanceAmount)})</span>
              </button>
            </div>
          )}

          {paymentLink && (
            <div className="cq-alert cq-alert--sage" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
              <span>Hosted payment link ready for {formatInr(paymentLink.amount)}.</span>
              {paymentLink.checkoutUrl.includes("/checkout/demo-pay") ? (
                <a href={paymentLink.checkoutUrl} className="cq-btn cq-btn--stitch cq-btn--sm">
                  <span>Complete Demo Payment</span>
                  <ExternalLink size={14} />
                </a>
              ) : (
                <a
                  href={paymentLink.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cq-btn cq-btn--stitch cq-btn--sm"
                >
                  <span>Open Payment Gateway</span>
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
          )}

          <div>
            <button
              type="button"
              className="cq-btn cq-btn--soft cq-btn--sm"
              onClick={() =>
                void downloadAuthorizedPdf(
                  `/quotes/${quote.id}/invoice`,
                  `${quote.quoteNumber}-invoice.pdf`
                ).catch((err) => {
                  showToast(err instanceof Error ? err.message : "Could not download invoice.");
                })
              }
            >
              <FileDown size={14} />
              <span>Download PDF Invoice</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}