"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileDown,
  LogOut,
  MapPin,
  Package,
  Palette,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { clientApi, downloadAuthorizedPdf, formatInr } from "@/lib/api";
import type {
  CustomerCommissionRequest,
  CustomerOrder,
  CustomerProfile,
  SavedAddress,
} from "@/lib/types";
import { useCart } from "@/components/CartContext";
import { BloomLoader, MiniSpinner } from "@/components/BrandLoaders";

type TabId = "orders" | "commissions" | "addresses" | "privacy";

function statusClass(status: string): string {
  if (["PAID", "SHIPPED", "DELIVERED", "DEPOSIT_PAID", "COMPLETED", "QUOTED"].includes(status)) {
    return "cq-status cq-status--ok";
  }
  if (["DISPUTED", "NEEDS_INFO", "REFUNDED_OUT_OF_STOCK", "REJECTED"].includes(status)) {
    return "cq-status cq-status--warn";
  }
  return "cq-status";
}

export default function AccountHubPage() {
  const router = useRouter();
  const { showToast, refreshCart } = useCart();

  const [tab, setTab] = useState<TabId>("orders");
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [commissions, setCommissions] = useState<CustomerCommissionRequest[]>([]);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add address form state
  const [addrLabel, setAddrLabel] = useState("Home");
  const [recipientName, setRecipientName] = useState("");
  const [phone, setPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [postalCode, setPostalCode] = useState("");

  // NEEDS_INFO response draft
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyUrl, setReplyUrl] = useState("");
  const [replyDesc, setReplyDesc] = useState("");

  // DPDP Erasure confirmation
  const [eraseConfirm, setEraseConfirm] = useState("");

  const loadAccount = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = await clientApi<CustomerProfile>("/auth/me");
      setProfile(meRes.data);
      const [ordRes, comRes, addrRes] = await Promise.all([
        clientApi<CustomerOrder[]>("/orders"),
        clientApi<CustomerCommissionRequest[]>("/custom-requests"),
        clientApi<SavedAddress[]>("/me/addresses"),
      ]);
      setOrders(ordRes.data);
      setCommissions(comRes.data);
      setAddresses(addrRes.data);
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const handleCancelOrder = async (orderId: string) => {
    if (!window.confirm("Cancel this paid order before shipment and initiate an automatic refund?")) {
      return;
    }
    setBusyId(orderId);
    try {
      await clientApi(`/orders/${orderId}/cancel`, { method: "POST" });
      showToast("Order cancelled and full refund initiated.");
      await loadAccount();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not cancel order.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId("add-address");
    try {
      await clientApi("/me/addresses", {
        method: "POST",
        body: JSON.stringify({
          label: addrLabel.trim(),
          recipientName: recipientName.trim(),
          phone: phone.trim(),
          line1: line1.trim(),
          city: city.trim(),
          state: stateName.trim(),
          postalCode: postalCode.trim(),
          country: "IN",
          isDefault: addresses.length === 0,
        }),
      });
      setRecipientName("");
      setPhone("");
      setLine1("");
      setCity("");
      setStateName("");
      setPostalCode("");
      showToast("Shipping address saved.");
      await loadAccount();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save address.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    setBusyId(id);
    try {
      await clientApi(`/me/addresses/${id}`, { method: "DELETE" });
      showToast("Address removed.");
      await loadAccount();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete address.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRespondNeedsInfo = async (e: React.FormEvent, reqId: string) => {
    e.preventDefault();
    setBusyId(reqId);
    try {
      await clientApi(`/custom-requests/${reqId}`, {
        method: "PUT",
        body: JSON.stringify({
          referenceUrl: replyUrl.trim(),
          description: replyDesc.trim(),
        }),
      });
      setReplyTargetId(null);
      showToast("Commission details updated for studio review.");
      await loadAccount();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update commission.");
    } finally {
      setBusyId(null);
    }
  };

  const handleLogout = async () => {
    await clientApi("/auth/logout", { method: "POST" }).catch(() => {});
    await refreshCart();
    router.replace("/");
  };

  const handleSelfErase = async () => {
    if (eraseConfirm !== "DELETE MY ACCOUNT") return;
    setBusyId("erase");
    try {
      await clientApi("/auth/me", { method: "DELETE" });
      showToast("Account scheduled for DPDP anonymization.");
      await refreshCart();
      router.replace("/");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete account.");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <section className="cq-sec">
        <div className="cq-wrap" style={{ display: "grid", placeItems: "center", padding: "72px 0" }}>
          <BloomLoader label="Opening your studio ledger…" />
        </div>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="cq-sec">
        <div className="cq-wrap">
          <div className="cq-auth-shell cq-card cq-card--stitched" style={{ textAlign: "center", padding: 48 }}>
            <p className="cq-eyebrow" style={{ justifyContent: "center" }}>
              Customer Hub
            </p>
            <h1 className="cq-h2" style={{ marginBottom: 12 }}>
              Sign in to view your <em>keepsakes.</em>
            </h1>
            <p className="cq-small" style={{ marginBottom: 24 }}>
              Access order receipts, saved addresses, custom commission quotes, and privacy controls.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <Link href="/login" className="cq-btn cq-btn--stitch">
                Sign In with Magic Link
              </Link>
              <Link href="/track" className="cq-btn cq-btn--soft">
                Track Guest Order
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-sec-head" style={{ marginBottom: 26 }}>
          <div>
            <p className="cq-eyebrow">Customer Account</p>
            <h1 className="cq-h2">
              Hello, <em>{profile.name || profile.email}</em>
            </h1>
            <p className="cq-small" style={{ margin: "6px 0 0" }}>
              {profile.email}
            </p>
          </div>
          <button type="button" className="cq-btn cq-btn--soft cq-btn--sm" onClick={() => void handleLogout()}>
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Account Navigation Tabs */}
        <div className="cq-tabs" role="tablist" aria-label="Account sections">
          <button type="button" role="tab" className="cq-tab-btn" aria-selected={tab === "orders"} onClick={() => setTab("orders")}>
            <Package size={14} />
            <span>Orders ({orders.length})</span>
          </button>
          <button type="button" role="tab" className="cq-tab-btn" aria-selected={tab === "commissions"} onClick={() => setTab("commissions")}>
            <Palette size={14} />
            <span>Commissions ({commissions.length})</span>
          </button>
          <button type="button" role="tab" className="cq-tab-btn" aria-selected={tab === "addresses"} onClick={() => setTab("addresses")}>
            <MapPin size={14} />
            <span>Addresses ({addresses.length})</span>
          </button>
          <button type="button" role="tab" className="cq-tab-btn" aria-selected={tab === "privacy"} onClick={() => setTab("privacy")}>
            <ShieldAlert size={14} />
            <span>DPDP Privacy</span>
          </button>
        </div>

        {/* TAB 1: ORDERS */}
        {tab === "orders" && (
          <div style={{ display: "grid", gap: 18 }}>
            {orders.length === 0 ? (
              <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: 44 }}>
                <p className="cq-lead" style={{ marginBottom: 18 }}>
                  No orders yet.
                </p>
                <Link href="/products" className="cq-btn cq-btn--stitch cq-btn--sm">
                  Explore Collection
                </Link>
              </div>
            ) : (
              orders.map((ord) => (
                <article key={ord.id} className="cq-card" style={{ display: "grid", gap: 14 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                    <div>
                      <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.2rem" }}>
                        {ord.orderNumber}
                      </strong>
                      <div className="cq-small">
                        Placed {new Date(ord.createdAt).toLocaleDateString("en-IN")} &middot; Total{" "}
                        <strong>{formatInr(ord.totalAmount)}</strong> (GST {ord.taxRateLocked}%)
                      </div>
                    </div>
                    <span className={statusClass(ord.status)}>{ord.status.replace(/_/g, " ")}</span>
                  </div>

                  <div style={{ borderTop: "1px dashed var(--cq-stitch)", paddingTop: 12, display: "grid", gap: 6 }}>
                    {ord.items.map((it, idx) => (
                      <div key={idx} style={{ display: "flex", justifyContent: "space-between", fontSize: 14.5 }}>
                        <span>
                          {it.productTitleSnapshot} ({it.variantLabelSnapshot}) &times; {it.quantity}
                        </span>
                        <span>{formatInr(it.unitPriceSnapshot)}</span>
                      </div>
                    ))}
                  </div>

                  {ord.trackingNumber && (
                    <div className="cq-alert cq-alert--sage">
                      <span>
                        Dispatched via <strong>{ord.carrierName}</strong> &middot; Tracking:{" "}
                        <code style={{ fontFamily: "var(--cq-mono)" }}>{ord.trackingNumber}</code>
                      </span>
                    </div>
                  )}

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    <button
                      type="button"
                      className="cq-btn cq-btn--soft cq-btn--sm"
                      onClick={() =>
                        void downloadAuthorizedPdf(
                          `/orders/${ord.id}/receipt`,
                          `${ord.orderNumber}-receipt.pdf`
                        ).catch((err) => {
                          showToast(err instanceof Error ? err.message : "Could not download receipt.");
                        })
                      }
                    >
                      <FileDown size={14} />
                      <span>Download PDF Receipt</span>
                    </button>

                    {ord.status === "PAID" && !profile.readOnly && (
                      <button
                        type="button"
                        className="cq-btn cq-btn--sm"
                        disabled={busyId === ord.id}
                        onClick={() => void handleCancelOrder(ord.id)}
                      >
                        {busyId === ord.id ? <MiniSpinner /> : null}
                        <span>Cancel &amp; Refund</span>
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>
        )}

        {/* TAB 2: CUSTOM COMMISSIONS & QUOTES */}
        {tab === "commissions" && (
          <div style={{ display: "grid", gap: 18 }}>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Link href="/custom" className="cq-btn cq-btn--stitch cq-btn--sm">
                New Commission Request
              </Link>
            </div>

            {commissions.length === 0 ? (
              <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: 44 }}>
                <p className="cq-lead">You haven&rsquo;t requested a custom commission yet.</p>
              </div>
            ) : (
              commissions.map((cr) => (
                <article key={cr.id} className="cq-card" style={{ display: "grid", gap: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                    <span className={statusClass(cr.status)}>{cr.status.replace(/_/g, " ")}</span>
                    <span className="cq-small">{new Date(cr.createdAt).toLocaleDateString("en-IN")}</span>
                  </div>
                  <p style={{ margin: 0 }}>{cr.description}</p>
                  <p className="cq-small" style={{ margin: 0, wordBreak: "break-all" }}>
                    Reference:{" "}
                    <a href={cr.referenceUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>
                      {cr.referenceUrl}
                    </a>
                  </p>

                  {cr.adminNote && (
                    <div className="cq-alert">
                      <span>
                        <strong>Studio note:</strong> {cr.adminNote}
                      </span>
                    </div>
                  )}

                  {cr.status === "NEEDS_INFO" && !profile.readOnly && (
                    replyTargetId === cr.id ? (
                      <form onSubmit={(e) => void handleRespondNeedsInfo(e, cr.id)} style={{ display: "grid", gap: 12 }}>
                        <div className="cq-field">
                          <label className="cq-label">Updated Reference URL</label>
                          <input type="url" required className="cq-input" value={replyUrl} onChange={(e) => setReplyUrl(e.target.value)} />
                        </div>
                        <div className="cq-field">
                          <label className="cq-label">Additional Details</label>
                          <textarea required rows={3} className="cq-textarea" value={replyDesc} onChange={(e) => setReplyDesc(e.target.value)} />
                        </div>
                        <div style={{ display: "flex", gap: 10 }}>
                          <button type="submit" className="cq-btn cq-btn--stitch cq-btn--sm" disabled={busyId === cr.id}>
                            Send Updated Specs
                          </button>
                          <button type="button" className="cq-btn cq-btn--soft cq-btn--sm" onClick={() => setReplyTargetId(null)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div>
                        <button
                          type="button"
                          className="cq-btn cq-btn--stitch cq-btn--sm"
                          onClick={() => {
                            setReplyTargetId(cr.id);
                            setReplyUrl(cr.referenceUrl);
                            setReplyDesc(cr.description);
                          }}
                        >
                          Reply with Details
                        </button>
                      </div>
                    )
                  )}

                  {cr.quotes.length > 0 && (
                    <div style={{ borderTop: "1px dashed var(--cq-stitch)", paddingTop: 12, display: "grid", gap: 10 }}>
                      <span className="cq-label">Issued Quotes</span>
                      {cr.quotes.map((q) => (
                        <div
                          key={q.id}
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                            padding: "12px 16px",
                            borderRadius: 14,
                            background: "var(--cq-linen)",
                            border: "1px solid var(--cq-line)",
                          }}
                        >
                          <div>
                            <strong style={{ fontFamily: "var(--cq-serif)" }}>{q.quoteNumber}</strong> &middot;{" "}
                            {formatInr(q.totalAmount)} ({q.depositPct}% deposit)
                          </div>
                          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            <span className={statusClass(q.status)}>{q.status.replace(/_/g, " ")}</span>
                            <Link href={`/account/quotes/${q.id}`} className="cq-btn cq-btn--soft cq-btn--sm">
                              Open Quote
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {/* TAB 3: SAVED ADDRESSES */}
        {tab === "addresses" && (
          <div className="cq-grid-2">
            <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
              {addresses.length === 0 ? (
                <div className="cq-card">
                  <p className="cq-small" style={{ margin: 0 }}>
                    No saved addresses yet. Add one for faster checkout.
                  </p>
                </div>
              ) : (
                addresses.map((addr) => (
                  <article key={addr.id} className="cq-card" style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                    <div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                        <strong>{addr.label}</strong>
                        {addr.isDefault && <span className="cq-tag cq-tag--sage">Default</span>}
                      </div>
                      <div className="cq-small">
                        {addr.recipientName} &middot; {addr.phone}
                        <br />
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ""}
                        <br />
                        {addr.city}, {addr.state} {addr.postalCode}
                      </div>
                    </div>
                    {!profile.readOnly && (
                      <button
                        type="button"
                        className="cq-icon-btn"
                        aria-label="Delete address"
                        style={{ alignSelf: "start", padding: 8 }}
                        disabled={busyId === addr.id}
                        onClick={() => void handleDeleteAddress(addr.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>

            {!profile.readOnly && (
              <form className="cq-card" onSubmit={handleAddAddress} style={{ display: "grid", gap: 14 }}>
                <h2 className="cq-h3">Add Shipping Address</h2>
                <div className="cq-grid-2">
                  <div className="cq-field">
                    <label className="cq-label">Label</label>
                    <input className="cq-input" required value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} />
                  </div>
                  <div className="cq-field">
                    <label className="cq-label">Recipient</label>
                    <input className="cq-input" required minLength={2} value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
                  </div>
                </div>
                <div className="cq-field">
                  <label className="cq-label">Phone</label>
                  <input className="cq-input" required minLength={8} value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
                <div className="cq-field">
                  <label className="cq-label">Address Line 1</label>
                  <input className="cq-input" required minLength={4} value={line1} onChange={(e) => setLine1(e.target.value)} />
                </div>
                <div className="cq-grid-3">
                  <div className="cq-field">
                    <label className="cq-label">City</label>
                    <input className="cq-input" required value={city} onChange={(e) => setCity(e.target.value)} />
                  </div>
                  <div className="cq-field">
                    <label className="cq-label">State</label>
                    <input className="cq-input" required value={stateName} onChange={(e) => setStateName(e.target.value)} />
                  </div>
                  <div className="cq-field">
                    <label className="cq-label">PIN</label>
                    <input className="cq-input" required minLength={4} value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="cq-btn cq-btn--stitch cq-btn--sm" disabled={busyId === "add-address"}>
                  Save Address
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 4: DPDP DATA ERASURE */}
        {tab === "privacy" && (
          <div className="cq-card cq-card--stitched" style={{ maxWidth: 680, display: "grid", gap: 16 }}>
            <h2 className="cq-h3">DPDP Act — Right to Erasure</h2>
            <p className="cq-small" style={{ margin: 0 }}>
              Deleting your account immediately revokes all active sessions, hard-deletes saved
              addresses, clears your basket, and queues your profile for permanent anonymization.
              Paid tax-ledger receipts are retained strictly as required by Indian tax law.
            </p>
            {!profile.readOnly && (
              <>
                <div className="cq-field">
                  <label htmlFor="dpdp-confirm" className="cq-label">
                    Type DELETE MY ACCOUNT to confirm
                  </label>
                  <input
                    id="dpdp-confirm"
                    type="text"
                    className="cq-input"
                    placeholder="DELETE MY ACCOUNT"
                    value={eraseConfirm}
                    onChange={(e) => setEraseConfirm(e.target.value)}
                  />
                </div>
                <div>
                  <button
                    type="button"
                    className="cq-btn"
                    disabled={eraseConfirm !== "DELETE MY ACCOUNT" || busyId === "erase"}
                    onClick={() => void handleSelfErase()}
                  >
                    {busyId === "erase" ? <MiniSpinner /> : null}
                    <span>Schedule Account Erasure</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}