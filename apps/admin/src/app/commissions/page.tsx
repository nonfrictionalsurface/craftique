"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, FileSpreadsheet, RefreshCw, Send, Truck } from "lucide-react";
import { computeQuoteFinancials } from "@craftique/shared";
import { adminApi, formatInr, toEtag } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

interface AdminQuote {
  id: string;
  requestId: string;
  quoteNumber: string;
  subtotalAmount: string;
  taxRateLocked: string;
  taxAmount: string;
  totalAmount: string;
  depositPct: number;
  depositAmount: string;
  balanceAmount: string;
  status: string;
  expiresAt: string;
  trackingNumber: string | null;
  carrierName: string | null;
  updatedAt: string;
}

interface AdminCustomRequest {
  id: string;
  referenceUrl: string;
  description: string;
  status: string;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
  customer: { id: string; email: string; name: string | null };
  quotes: AdminQuote[];
}

interface QuoteDraft {
  subtotal: string;
  taxRate: string;
  depositPct: string;
}

interface ReviseDraft {
  subtotal: string;
  depositPct: string;
  reason: string;
}

function normalizeDecimal(val: string, fallback: string): string {
  const num = Number.parseFloat(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num.toFixed(2);
}

export default function AdminCommissionsPage() {
  const [requests, setRequests] = useState<AdminCustomRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [quoteDrafts, setQuoteDrafts] = useState<Record<string, QuoteDraft>>({});
  const [reviseOpenId, setReviseOpenId] = useState<string | null>(null);
  const [reviseDraft, setReviseDraft] = useState<ReviseDraft>({
    subtotal: "",
    depositPct: "50",
    reason: "",
  });
  const [shipDrafts, setShipDrafts] = useState<Record<string, { carrier: string; tracking: string }>>({});

  const loadRequests = useCallback(async () => {
    try {
      const res = await adminApi<AdminCustomRequest[]>("/admin/custom-requests");
      setRequests(res.data);
    } catch {
      // AdminShell handles 401 redirect
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const getQuoteDraft = (reqId: string): QuoteDraft =>
    quoteDrafts[reqId] ?? { subtotal: "5000.00", taxRate: "18.00", depositPct: "50" };

  const handleRequestStatus = async (
    req: AdminCustomRequest,
    status: "UNDER_REVIEW" | "NEEDS_INFO" | "REJECTED"
  ) => {
    const adminNote = (noteDrafts[req.id] ?? req.adminNote ?? "").trim();
    if (status === "NEEDS_INFO" && adminNote.length < 4) {
      setError("Please add a studio note explaining what extra details you need.");
      return;
    }
    setBusyId(req.id);
    setError(null);
    try {
      await adminApi(`/admin/custom-requests/${req.id}/status`, {
        method: "PUT",
        ifMatch: toEtag(req.updatedAt),
        body: JSON.stringify({
          status,
          ...(adminNote ? { adminNote } : {}),
        }),
      });
      setFeedback(`Commission request marked ${status.replace(/_/g, " ")}.`);
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update request status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateQuote = async (e: React.FormEvent, reqId: string) => {
    e.preventDefault();
    const draft = getQuoteDraft(reqId);
    setBusyId(`quote-${reqId}`);
    setError(null);
    try {
      const res = await adminApi<AdminQuote>("/admin/quotes", {
        method: "POST",
        body: JSON.stringify({
          requestId: reqId,
          subtotalAmount: normalizeDecimal(draft.subtotal, "1000.00"),
          taxRateLocked: normalizeDecimal(draft.taxRate, "18.00"),
          depositPct: Math.min(100, Math.max(20, Number.parseInt(draft.depositPct, 10) || 50)),
        }),
      });
      setFeedback(`Issued tax-locked quote ${res.data.quoteNumber} (${formatInr(res.data.totalAmount)}).`);
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not issue quote.");
    } finally {
      setBusyId(null);
    }
  };

  const handleReviseQuote = async (e: React.FormEvent, quote: AdminQuote) => {
    e.preventDefault();
    if (reviseDraft.reason.trim().length < 5) {
      setError("Enter a short revision reason (min 5 characters).");
      return;
    }
    setBusyId(quote.id);
    setError(null);
    try {
      await adminApi(`/admin/quotes/${quote.id}/revise`, {
        method: "POST",
        ifMatch: toEtag(quote.updatedAt),
        body: JSON.stringify({
          subtotalAmount: normalizeDecimal(reviseDraft.subtotal, quote.subtotalAmount),
          depositPct: Math.min(100, Math.max(20, Number.parseInt(reviseDraft.depositPct, 10) || quote.depositPct)),
          reason: reviseDraft.reason.trim(),
        }),
      });
      setReviseOpenId(null);
      setFeedback(`Revised ${quote.quoteNumber}. Original locked GST (${quote.taxRateLocked}%) preserved.`);
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quote revision failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvanceQuote = async (
    quote: AdminQuote,
    status: "IN_PRODUCTION" | "FINAL_PAYMENT_PENDING" | "COMPLETED"
  ) => {
    const ship = shipDrafts[quote.id];
    setBusyId(quote.id);
    setError(null);
    try {
      await adminApi(`/admin/quotes/${quote.id}/status`, {
        method: "PUT",
        ifMatch: toEtag(quote.updatedAt),
        body: JSON.stringify({
          status,
          ...(ship?.carrier?.trim() ? { carrierName: ship.carrier.trim() } : {}),
          ...(ship?.tracking?.trim() ? { trackingNumber: ship.tracking.trim() } : {}),
        }),
      });
      setFeedback(`Quote ${quote.quoteNumber} transitioned to ${status.replace(/_/g, " ")}.`);
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not advance quote status.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">Bespoke Studio Workbench</p>
          <h1 className="adm-h1">Commissions &amp; Tax-Locked Quotes ({requests.length})</h1>
        </div>
        <button type="button" className="adm-btn adm-btn--sm" onClick={() => void loadRequests()}>
          <RefreshCw size={13} />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="adm-alert" style={{ marginBottom: 16 }}><span>{error}</span></div>}
      {feedback && <div className="adm-alert adm-alert--ok" style={{ marginBottom: 16 }}><span>{feedback}</span></div>}

      <div style={{ display: "grid", gap: 18 }}>
        {requests.length === 0 ? (
          <div className="adm-card adm-card--stitched">
            <p className="adm-muted" style={{ margin: 0 }}>
              No custom commission requests submitted yet. Requests created on storefront /custom appear here.
            </p>
          </div>
        ) : (
          requests.map((req) => {
            const draft = getQuoteDraft(req.id);
            let preview: ReturnType<typeof computeQuoteFinancials> | null = null;
            try {
              preview = computeQuoteFinancials({
                subtotalAmount: normalizeDecimal(draft.subtotal, "0.00"),
                taxRateLocked: normalizeDecimal(draft.taxRate, "18.00"),
                depositPct: Math.min(100, Math.max(20, Number.parseInt(draft.depositPct, 10) || 50)),
              });
            } catch {
              preview = null;
            }

            const canIssueQuote = ["REQUESTED", "UNDER_REVIEW", "NEEDS_INFO"].includes(req.status);

            return (
              <article key={req.id} className="adm-card" style={{ display: "grid", gap: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.15rem" }}>
                      {req.customer.name || req.customer.email}
                    </strong>
                    <div className="adm-muted">
                      {req.customer.email} &middot; {new Date(req.createdAt).toLocaleString("en-IN")}
                    </div>
                  </div>
                  <span className={req.status === "NEEDS_INFO" || req.status === "REJECTED" ? "adm-badge adm-badge--warn" : "adm-badge adm-badge--ok"}>
                    {req.status.replace(/_/g, " ")}
                  </span>
                </div>

                <p style={{ margin: 0 }}>{req.description}</p>

                <div className="adm-muted" style={{ display: "flex", alignItems: "center", gap: 6, wordBreak: "break-all" }}>
                  <span>Reference:</span>
                  <a href={req.referenceUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span>{req.referenceUrl}</span>
                    <ExternalLink size={12} />
                  </a>
                </div>

                {req.status !== "CLOSED" && req.status !== "REJECTED" && (
                  <div className="adm-inline-row" style={{ borderTop: "1px dashed var(--cq-stitch)", paddingTop: 12 }}>
                    <input
                      className="adm-input"
                      style={{ flex: "1 1 240px" }}
                      placeholder="Studio note for customer (required for NEEDS_INFO email)"
                      value={noteDrafts[req.id] ?? req.adminNote ?? ""}
                      onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                    />
                    <button type="button" className="adm-btn adm-btn--sm" disabled={busyId === req.id} onClick={() => void handleRequestStatus(req, "UNDER_REVIEW")}>
                      Under Review
                    </button>
                    <button type="button" className="adm-btn adm-btn--sm" disabled={busyId === req.id} onClick={() => void handleRequestStatus(req, "NEEDS_INFO")}>
                      <Send size={12} />
                      <span>Ask More Info</span>
                    </button>
                    <button type="button" className="adm-btn adm-btn--sm adm-btn--danger" disabled={busyId === req.id} onClick={() => void handleRequestStatus(req, "REJECTED")}>
                      Decline
                    </button>
                  </div>
                )}

                {canIssueQuote && (
                  <form className="adm-quote-box" onSubmit={(e) => void handleCreateQuote(e, req.id)}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <FileSpreadsheet size={15} />
                      <strong style={{ fontFamily: "var(--cq-serif)" }}>Issue Tax-Locked Quote (48h TTL)</strong>
                    </div>

                    <div className="adm-grid-3">
                      <div className="adm-field">
                        <label className="adm-label">Craft Subtotal (INR)</label>
                        <input
                          className="adm-input"
                          required
                          value={draft.subtotal}
                          onChange={(e) =>
                            setQuoteDrafts((prev) => ({ ...prev, [req.id]: { ...draft, subtotal: e.target.value } }))
                          }
                        />
                      </div>
                      <div className="adm-field">
                        <label className="adm-label">Locked GST % (Immutable)</label>
                        <input
                          className="adm-input"
                          required
                          value={draft.taxRate}
                          onChange={(e) =>
                            setQuoteDrafts((prev) => ({ ...prev, [req.id]: { ...draft, taxRate: e.target.value } }))
                          }
                        />
                      </div>
                      <div className="adm-field">
                        <label className="adm-label">Deposit % (20–100)</label>
                        <input
                          className="adm-input"
                          type="number"
                          min={20}
                          max={100}
                          required
                          value={draft.depositPct}
                          onChange={(e) =>
                            setQuoteDrafts((prev) => ({ ...prev, [req.id]: { ...draft, depositPct: e.target.value } }))
                          }
                        />
                      </div>
                    </div>

                    {preview && (
                      <div className="adm-quote-math">
                        <div>
                          <span className="adm-label">Tax ({preview.taxRateLocked}%)</span>
                          <b>{formatInr(preview.taxAmount)}</b>
                        </div>
                        <div>
                          <span className="adm-label">Total Quote</span>
                          <b>{formatInr(preview.totalAmount)}</b>
                        </div>
                        <div>
                          <span className="adm-label">Deposit ({preview.depositPct}%)</span>
                          <b>{formatInr(preview.depositAmount)}</b>
                        </div>
                        <div>
                          <span className="adm-label">Final Balance</span>
                          <b>{formatInr(preview.balanceAmount)}</b>
                        </div>
                      </div>
                    )}

                    <div>
                      <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busyId === `quote-${req.id}`}>
                        Issue Tax-Locked Quote
                      </button>
                    </div>
                  </form>
                )}

                {req.quotes.length > 0 && (
                  <div style={{ display: "grid", gap: 12 }}>
                    <span className="adm-label">Issued Quotes</span>
                    {req.quotes.map((q) => {
                      const ship = shipDrafts[q.id] ?? { carrier: q.carrierName ?? "", tracking: q.trackingNumber ?? "" };
                      const canRevise = q.status === "QUOTED" || q.status === "REVISION_REQUESTED";

                      return (
                        <div key={q.id} className="adm-quote-box">
                          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                            <div>
                              <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.08rem" }}>{q.quoteNumber}</strong>
                              <span className="adm-muted"> &middot; Locked GST {q.taxRateLocked}% &middot; Expires {new Date(q.expiresAt).toLocaleString("en-IN")}</span>
                            </div>
                            <span className={q.status === "DISPUTED" || q.status === "EXPIRED" ? "adm-badge adm-badge--warn" : "adm-badge adm-badge--ok"}>
                              {q.status.replace(/_/g, " ")}
                            </span>
                          </div>

                          <div className="adm-quote-math">
                            <div><span className="adm-label">Subtotal</span><b>{formatInr(q.subtotalAmount)}</b></div>
                            <div><span className="adm-label">Total</span><b>{formatInr(q.totalAmount)}</b></div>
                            <div><span className="adm-label">Deposit ({q.depositPct}%)</span><b>{formatInr(q.depositAmount)}</b></div>
                            <div><span className="adm-label">Balance</span><b>{formatInr(q.balanceAmount)}</b></div>
                          </div>

                          {canRevise && (
                            reviseOpenId === q.id ? (
                              <form onSubmit={(e) => void handleReviseQuote(e, q)} style={{ display: "grid", gap: 10 }}>
                                <div className="adm-grid-3">
                                  <div className="adm-field">
                                    <label className="adm-label">New Subtotal (INR)</label>
                                    <input
                                      className="adm-input"
                                      required
                                      value={reviseDraft.subtotal}
                                      onChange={(e) => setReviseDraft((d) => ({ ...d, subtotal: e.target.value }))}
                                    />
                                  </div>
                                  <div className="adm-field">
                                    <label className="adm-label">Deposit %</label>
                                    <input
                                      className="adm-input"
                                      type="number"
                                      min={20}
                                      max={100}
                                      required
                                      value={reviseDraft.depositPct}
                                      onChange={(e) => setReviseDraft((d) => ({ ...d, depositPct: e.target.value }))}
                                    />
                                  </div>
                                  <div className="adm-field">
                                    <label className="adm-label">Revision Reason</label>
                                    <input
                                      className="adm-input"
                                      required
                                      placeholder="Updated hoop size & linen trim"
                                      value={reviseDraft.reason}
                                      onChange={(e) => setReviseDraft((d) => ({ ...d, reason: e.target.value }))}
                                    />
                                  </div>
                                </div>
                                <div className="adm-inline-row">
                                  <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busyId === q.id}>
                                    Save Revision (Keeps {q.taxRateLocked}% GST)
                                  </button>
                                  <button type="button" className="adm-btn adm-btn--sm" onClick={() => setReviseOpenId(null)}>
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <div>
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm"
                                  onClick={() => {
                                    setReviseOpenId(q.id);
                                    setReviseDraft({
                                      subtotal: q.subtotalAmount,
                                      depositPct: String(q.depositPct),
                                      reason: "",
                                    });
                                  }}
                                >
                                  Revise Quote
                                </button>
                              </div>
                            )
                          )}

                          {q.status === "DEPOSIT_PAID" && (
                            <div>
                              <button
                                type="button"
                                className="adm-btn adm-btn--primary adm-btn--sm"
                                disabled={busyId === q.id}
                                onClick={() => void handleAdvanceQuote(q, "IN_PRODUCTION")}
                              >
                                <CheckCircle2 size={13} />
                                <span>Start Production</span>
                              </button>
                            </div>
                          )}

                          {q.status === "IN_PRODUCTION" && (
                            <div className="adm-inline-row">
                              <input
                                className="adm-input"
                                style={{ width: 170 }}
                                placeholder="Carrier (optional)"
                                value={ship.carrier}
                                onChange={(e) =>
                                  setShipDrafts((prev) => ({ ...prev, [q.id]: { ...ship, carrier: e.target.value } }))
                                }
                              />
                              <input
                                className="adm-input"
                                style={{ width: 200 }}
                                placeholder="Tracking Number (optional)"
                                value={ship.tracking}
                                onChange={(e) =>
                                  setShipDrafts((prev) => ({ ...prev, [q.id]: { ...ship, tracking: e.target.value } }))
                                }
                              />
                              <button
                                type="button"
                                className="adm-btn adm-btn--primary adm-btn--sm"
                                disabled={busyId === q.id}
                                onClick={() => void handleAdvanceQuote(q, "FINAL_PAYMENT_PENDING")}
                              >
                                <Truck size={13} />
                                <span>Ready for Final Balance</span>
                              </button>
                            </div>
                          )}

                          {q.status === "FINAL_PAYMENT_PENDING" && q.depositPct === 100 && (
                            <div>
                              <button
                                type="button"
                                className="adm-btn adm-btn--primary adm-btn--sm"
                                disabled={busyId === q.id}
                                onClick={() => void handleAdvanceQuote(q, "COMPLETED")}
                              >
                                <CheckCircle2 size={13} />
                                <span>Mark Completed (100% Prepaid)</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </AdminShell>
  );
}