"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, RotateCcw, Truck } from "lucide-react";
import { adminApi, formatInr, toEtag } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

interface AdminRefund {
  id: string;
  amount: string;
  reason: string;
  status: string;
}

interface AdminPayment {
  id: string;
  gateway: string;
  amount: string;
  status: string;
  refunds: AdminRefund[];
}

interface AdminOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  customerEmailSnapshot: string;
  status: string;
  totalAmount: string;
  trackingNumber: string | null;
  carrierName: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{ productTitleSnapshot: string; variantLabelSnapshot: string; quantity: number }>;
  payments: AdminPayment[];
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [handoffUrl, setHandoffUrl] = useState<string | null>(null);

  const [trackingDraft, setTrackingDraft] = useState<Record<string, { carrier: string; code: string }>>({});
  const [refundDraft, setRefundDraft] = useState<Record<string, string>>({});

  const loadOrders = useCallback(async () => {
    try {
      const res = await adminApi<AdminOrder[]>("/admin/orders");
      setOrders(res.data);
    } catch {
      // Shell handles auth
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleMarkShipped = async (order: AdminOrder) => {
    const draft = trackingDraft[order.id];
    if (!draft?.carrier?.trim() || !draft?.code?.trim()) {
      setError("Enter both carrier name and tracking number before marking SHIPPED.");
      return;
    }
    setBusyId(order.id);
    setError(null);
    try {
      await adminApi(`/admin/orders/${order.id}/status`, {
        method: "PUT",
        ifMatch: toEtag(order.updatedAt),
        body: JSON.stringify({
          status: "SHIPPED",
          carrierName: draft.carrier.trim(),
          trackingNumber: draft.code.trim(),
        }),
      });
      setFeedback(`Order ${order.orderNumber} marked SHIPPED.`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update order status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkDelivered = async (order: AdminOrder) => {
    setBusyId(order.id);
    setError(null);
    try {
      await adminApi(`/admin/orders/${order.id}/status`, {
        method: "PUT",
        ifMatch: toEtag(order.updatedAt),
        body: JSON.stringify({ status: "DELIVERED" }),
      });
      setFeedback(`Order ${order.orderNumber} marked DELIVERED.`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark delivered.");
    } finally {
      setBusyId(null);
    }
  };

  const handleManualRefund = async (payment: AdminPayment) => {
    const amount = (refundDraft[payment.id] ?? payment.amount).trim();
    if (!window.confirm(`Issue manual refund of INR ${amount}? Enforced by trg_prevent_over_refund.`)) {
      return;
    }
    setBusyId(payment.id);
    setError(null);
    try {
      await adminApi(`/admin/payments/${payment.id}/refund`, {
        method: "POST",
        idempotencyKey: crypto.randomUUID(),
        body: JSON.stringify({ amount, reason: "ADMIN_MANUAL" }),
      });
      setFeedback(`Manual refund of INR ${amount} succeeded.`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refund rejected.");
    } finally {
      setBusyId(null);
    }
  };

  const handleImpersonate = async (customerId: string) => {
    const reason = window.prompt("Enter support audit reason (min 5 characters):");
    if (!reason || reason.trim().length < 5) return;
    setBusyId(customerId);
    setError(null);
    try {
      const res = await adminApi<{ handoffUrl: string; expiresInSeconds: number }>("/admin/impersonate", {
        method: "POST",
        body: JSON.stringify({ customerId, reason: reason.trim() }),
      });
      setHandoffUrl(res.data.handoffUrl);
      setFeedback("30-second read-only impersonation handoff link minted & audited.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mint impersonation handoff.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">Fulfillment &amp; Financial Ledger</p>
          <h1 className="adm-h1">Orders &amp; Refunds ({orders.length})</h1>
        </div>
      </div>

      {error && <div className="adm-alert" style={{ marginBottom: 16 }}><span>{error}</span></div>}
      {feedback && <div className="adm-alert adm-alert--ok" style={{ marginBottom: 16 }}><span>{feedback}</span></div>}
      {handoffUrl && (
        <div className="adm-alert adm-alert--warn" style={{ marginBottom: 16, justifyContent: "space-between", flexWrap: "wrap" }}>
          <span><strong>30s Read-Only Support Link:</strong> Open in storefront tab to inspect customer view.</span>
          <a href={handoffUrl} target="_blank" rel="noopener noreferrer" className="adm-btn adm-btn--primary adm-btn--sm">
            Open Support View
          </a>
        </div>
      )}

      <div style={{ display: "grid", gap: 16 }}>
        {orders.length === 0 ? (
          <div className="adm-card">
            <p className="adm-muted" style={{ margin: 0 }}>No orders recorded yet.</p>
          </div>
        ) : (
          orders.map((ord) => {
            const draft = trackingDraft[ord.id] ?? { carrier: "", code: "" };
            const paidPayment = ord.payments.find((p) => p.status === "SUCCEEDED");
            return (
              <article key={ord.id} className="adm-card" style={{ display: "grid", gap: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.2rem" }}>
                      {ord.orderNumber}
                    </strong>{" "}
                    &middot; <span>{formatInr(ord.totalAmount)}</span>
                    <div className="adm-muted">
                      {ord.customerEmailSnapshot} &middot; {new Date(ord.createdAt).toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className={ord.status === "DISPUTED" ? "adm-badge adm-badge--warn" : "adm-badge adm-badge--ok"}>
                      {ord.status}
                    </span>
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm"
                      disabled={busyId === ord.customerId}
                      onClick={() => void handleImpersonate(ord.customerId)}
                    >
                      <Eye size={12} />
                      <span>Support View</span>
                    </button>
                  </div>
                </div>

                <div style={{ fontSize: 14 }}>
                  {ord.items.map((it, i) => (
                    <div key={i}>
                      {it.productTitleSnapshot} ({it.variantLabelSnapshot}) &times; {it.quantity}
                    </div>
                  ))}
                </div>

                {ord.status === "PAID" && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                    <input
                      className="adm-input"
                      style={{ width: 170 }}
                      placeholder="Carrier (DTDC / BlueDart)"
                      value={draft.carrier}
                      onChange={(e) =>
                        setTrackingDraft((prev) => ({ ...prev, [ord.id]: { ...draft, carrier: e.target.value } }))
                      }
                    />
                    <input
                      className="adm-input"
                      style={{ width: 200 }}
                      placeholder="Tracking Number"
                      value={draft.code}
                      onChange={(e) =>
                        setTrackingDraft((prev) => ({ ...prev, [ord.id]: { ...draft, code: e.target.value } }))
                      }
                    />
                    <button
                      type="button"
                      className="adm-btn adm-btn--primary adm-btn--sm"
                      disabled={busyId === ord.id}
                      onClick={() => void handleMarkShipped(ord)}
                    >
                      <Truck size={13} />
                      <span>Mark Shipped</span>
                    </button>
                  </div>
                )}

                {ord.status === "SHIPPED" && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                    <span className="adm-muted">
                      Tracking: {ord.carrierName} / {ord.trackingNumber}
                    </span>
                    <button
                      type="button"
                      className="adm-btn adm-btn--primary adm-btn--sm"
                      disabled={busyId === ord.id}
                      onClick={() => void handleMarkDelivered(ord)}
                    >
                      <CheckCircle2 size={13} />
                      <span>Mark Delivered</span>
                    </button>
                  </div>
                )}

                {paidPayment && (
                  <div style={{ borderTop: "1px dashed var(--cq-stitch)", paddingTop: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                    <span className="adm-muted">
                      Settled via {paidPayment.gateway} ({formatInr(paidPayment.amount)}) &middot;{" "}
                      {paidPayment.refunds.length} refund(s)
                    </span>
                    <input
                      className="adm-input"
                      style={{ width: 130 }}
                      placeholder={paidPayment.amount}
                      value={refundDraft[paidPayment.id] ?? paidPayment.amount}
                      onChange={(e) =>
                        setRefundDraft((prev) => ({ ...prev, [paidPayment.id]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm adm-btn--danger"
                      disabled={busyId === paidPayment.id}
                      onClick={() => void handleManualRefund(paidPayment)}
                    >
                      <RotateCcw size={12} />
                      <span>Issue Manual Refund</span>
                    </button>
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