"use client";
import { DemoNotice } from "@/components/DemoNotice";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Clock,
  Copy,
  ExternalLink,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { computeOrderFinancials } from "@craftique/shared";
import { clientApi, formatInr } from "@/lib/api";
import type {
  CheckoutInitiateResponse,
  SavedAddress,
  StorefrontPackagingOption,
} from "@/lib/types";
import { useCart } from "./CartContext";
import { MiniSpinner } from "./BrandLoaders";

export function CheckoutClient({
  packagingOptions,
}: {
  packagingOptions: StorefrontPackagingOption[];
}) {
  const { cart, loading: cartLoading, updateQuantity, removeItem, showToast } = useCart();

  const [packagingId, setPackagingId] = useState<string>(packagingOptions[0]?.id ?? "");
  const [gateway, setGateway] = useState<"STRIPE" | "RAZORPAY">("STRIPE");
  const [signedInUser, setSignedInUser] = useState<{ email: string; name: string | null } | null>(
    null
  );
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");

  // Guest / new address fields
  const [customerEmail, setCustomerEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [phone, setPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [postalCode, setPostalCode] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeLock, setActiveLock] = useState<CheckoutInitiateResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  // Detect optional signed-in L1 session and saved addresses
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const meRes = await clientApi<{ email: string; name: string | null }>("/auth/me");
        if (!mounted) return;
        setSignedInUser(meRes.data);
        const addrRes = await clientApi<SavedAddress[]>("/me/addresses");
        if (!mounted) return;
        setSavedAddresses(addrRes.data);
        const def = addrRes.data.find((a) => a.isDefault) ?? addrRes.data[0];
        if (def) setSelectedAddressId(def.id);
      } catch {
        // Guest shopper (L0)
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // 10-minute reservation countdown timer
  useEffect(() => {
    if (!activeLock || secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [activeLock, secondsLeft]);

  const selectedPkg = packagingOptions.find((p) => p.id === packagingId);

  const financials = useMemo(() => {
    if (cart.items.length === 0) return null;
    try {
      return computeOrderFinancials({
        items: cart.items.map((i) => ({ unitPrice: i.unitPrice, quantity: i.quantity })),
        packagingPrice: selectedPkg?.price ?? "0.00",
        taxRateLocked: "18.00",
      });
    } catch {
      return null;
    }
  }, [cart.items, selectedPkg]);

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        kind: "STANDARD_ORDER",
        gateway,
        ...(packagingId ? { packagingOptionId: packagingId } : {}),
      };

      if (signedInUser && selectedAddressId) {
        payload.addressId = selectedAddressId;
      } else {
        if (!signedInUser) {
          payload.customerEmail = customerEmail.trim();
        }
        payload.shippingAddress = {
          recipientName: recipientName.trim(),
          phone: phone.trim(),
          line1: line1.trim(),
          ...(line2.trim() ? { line2: line2.trim() } : {}),
          city: city.trim(),
          state: stateName.trim(),
          postalCode: postalCode.trim(),
          country: "IN",
        };
      }

      const res = await clientApi<CheckoutInitiateResponse>("/checkout/initiate", {
        method: "POST",
        idempotencyKey: crypto.randomUUID(),
        body: JSON.stringify(payload),
      });

      setActiveLock(res.data);
      setSecondsLeft(res.data.expiresInSeconds);
      showToast(`Order ${res.data.orderNumber} reserved for 10 minutes.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start checkout.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseLock = async () => {
    try {
      await clientApi("/checkout/lock", {
        method: "DELETE",
        body: JSON.stringify({ kind: "STANDARD_ORDER" }),
      });
      setActiveLock(null);
      setSecondsLeft(0);
      showToast("Reservation lock released.");
    } catch {
      setActiveLock(null);
    }
  };

  const formattedClock = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(
    secondsLeft % 60
  ).padStart(2, "0")}`;

  if (cart.items.length === 0 && !activeLock) {
    return (
      <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: 54 }}>
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            margin: "0 auto 18px",
            background: "var(--cq-blush-soft)",
            display: "grid",
            placeItems: "center",
            color: "var(--cq-rose-deep)",
          }}
        >
          <ShoppingBag size={24} strokeWidth={1.6} />
        </div>
        <h2 className="cq-h2" style={{ marginBottom: 10 }}>
          Nothing in your basket yet.
        </h2>
        <p className="cq-lead" style={{ marginBottom: 26 }}>
          Shall we find something made with heart?
        </p>
        <Link href="/products" className="cq-btn cq-btn--stitch">
          Explore the Collection
        </Link>
      </div>
    );
  }

  return (
    <div className="cq-checkout-grid">
      {/* Left Column: Basket Items & Shipping Form */}
      <div style={{ display: "grid", gap: 24 }}>
        {/* Basket List */}
        <div className="cq-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h2 className="cq-h3">Your Basket ({cart.itemCount})</h2>
            <Link href="/products" className="cq-small">
              Continue browsing
            </Link>
          </div>

          {cart.items.map((item) => (
            <div key={item.variantId} className="cq-basket-row">
              <div>
                <Link href={`/products/${item.product.slug}`} style={{ fontFamily: "var(--cq-serif)", fontSize: "1.1rem" }}>
                  {item.product.title}
                </Link>
                <div className="cq-small">
                  {item.label} &middot; {formatInr(item.unitPrice)} each
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div className="cq-qty">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={cartLoading || item.quantity <= 1}
                    onClick={() => void updateQuantity(item.variantId, item.quantity - 1)}
                  >
                    <Minus size={13} />
                  </button>
                  <span>{item.quantity}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={cartLoading || item.quantity >= Math.min(10, item.availableInventory)}
                    onClick={() => void updateQuantity(item.variantId, item.quantity + 1)}
                  >
                    <Plus size={13} />
                  </button>
                </div>

                <button
                  type="button"
                  className="cq-icon-btn"
                  aria-label={`Remove ${item.product.title}`}
                  style={{ padding: 8 }}
                  onClick={() => void removeItem(item.variantId)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Active Reservation Lock Panel OR Shipping Form */}
        {activeLock ? (
          <div className="cq-lock-banner">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <span className="cq-tag cq-tag--sage">Order Reserved: {activeLock.orderNumber}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "var(--cq-mono)", fontSize: 14 }}>
                <Clock size={15} />
                {secondsLeft > 0 ? `${formattedClock} remaining` : "Lock expired — refresh basket"}
              </span>
            </div>

            <p style={{ margin: 0 }}>
              Your handcrafted pieces are held exclusively for you while you complete payment of{" "}
              <strong>{formatInr(activeLock.totalAmount)}</strong> on the hosted gateway.
            </p>

            {activeLock.guestAccessToken && (
              <div className="cq-alert cq-alert--sage" style={{ flexDirection: "column", gap: 6 }}>
                <strong>Save your guest tracking code:</strong>
                <div style={{ display: "flex", gap: 10, alignItems: "center", width: "100%", flexWrap: "wrap" }}>
                  <code style={{ fontFamily: "var(--cq-mono)", fontSize: 12.5, wordBreak: "break-all" }}>
                    {activeLock.guestAccessToken}
                  </code>
                  <button
                    type="button"
                    className="cq-btn cq-btn--soft cq-btn--sm"
                    onClick={() => {
                      void navigator.clipboard.writeText(activeLock.guestAccessToken!);
                      showToast("Tracking token copied.");
                    }}
                  >
                    <Copy size={13} />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {activeLock.checkoutUrl.includes("/checkout/demo-pay") ? (
                <a href={activeLock.checkoutUrl} className="cq-btn cq-btn--stitch">
                  <span>Complete Demo Payment</span>
                  <ExternalLink size={14} />
                </a>
              ) : (
                <a
                  href={activeLock.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cq-btn cq-btn--stitch"
                >
                  <span>Proceed to Hosted Payment</span>
                  <ExternalLink size={14} />
                </a>
              )}

              <Link
                href={`/checkout/success?order=${encodeURIComponent(activeLock.orderNumber)}`}
                className="cq-btn cq-btn--soft"
              >
                Order Summary
              </Link>

              <button type="button" className="cq-btn cq-btn--soft" onClick={() => void handleReleaseLock()}>
                Release Lock &amp; Edit
              </button>
            </div>
          </div>
        ) : (
          <form className="cq-card" onSubmit={handleCheckoutSubmit} style={{ display: "grid", gap: 20 }}>
            <h2 className="cq-h3">Shipping &amp; Packaging</h2>

            {error && (
              <div className="cq-alert">
                <AlertCircle size={18} style={{ flex: "none", marginTop: 2 }} />
                <span>{error}</span>
              </div>
            )}

            {/* Packaging Selector */}
            {packagingOptions.length > 0 && (
              <div style={{ display: "grid", gap: 8 }}>
                <span className="cq-label">Parcel Wrapping</span>
                <div className="cq-variant-list">
                  {packagingOptions.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      className="cq-variant-opt"
                      aria-pressed={packagingId === pkg.id}
                      onClick={() => setPackagingId(pkg.id)}
                    >
                      <div>
                        <div style={{ fontFamily: "var(--cq-serif)" }}>{pkg.name}</div>
                        <div className="cq-small" style={{ fontSize: 12.5 }}>
                          {pkg.description}
                        </div>
                      </div>
                      <span>{Number.parseFloat(pkg.price) === 0 ? "Complimentary" : formatInr(pkg.price)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Signed-in Saved Addresses */}
            {signedInUser && savedAddresses.length > 0 && (
              <div style={{ display: "grid", gap: 8 }}>
                <span className="cq-label">Saved Addresses ({signedInUser.email})</span>
                <div className="cq-variant-list">
                  {savedAddresses.map((addr) => (
                    <button
                      key={addr.id}
                      type="button"
                      className="cq-variant-opt"
                      aria-pressed={selectedAddressId === addr.id}
                      onClick={() => setSelectedAddressId(addr.id)}
                    >
                      <div>
                        <strong>{addr.label}</strong> — {addr.recipientName}
                        <div className="cq-small">
                          {addr.line1}, {addr.city}, {addr.state} {addr.postalCode}
                        </div>
                      </div>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="cq-pill-btn"
                    style={{ justifySelf: "start" }}
                    aria-pressed={selectedAddressId === ""}
                    onClick={() => setSelectedAddressId("")}
                  >
                    Use a different address
                  </button>
                </div>
              </div>
            )}

            {/* Manual / Guest Shipping Fields */}
            {(!signedInUser || selectedAddressId === "") && (
              <div style={{ display: "grid", gap: 14 }}>
                {!signedInUser && (
                  <div className="cq-field">
                    <label htmlFor="chk-email" className="cq-label">
                      Email for Receipt &amp; Tracking
                    </label>
                    <input
                      id="chk-email"
                      type="email"
                      required
                      className="cq-input"
                      placeholder="you@example.com"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                  </div>
                )}

                <div className="cq-grid-2">
                  <div className="cq-field">
                    <label htmlFor="chk-name" className="cq-label">
                      Recipient Name
                    </label>
                    <input
                      id="chk-name"
                      type="text"
                      required
                      minLength={2}
                      className="cq-input"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                    />
                  </div>
                  <div className="cq-field">
                    <label htmlFor="chk-phone" className="cq-label">
                      Phone Number
                    </label>
                    <input
                      id="chk-phone"
                      type="tel"
                      required
                      minLength={8}
                      className="cq-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="cq-field">
                  <label htmlFor="chk-line1" className="cq-label">
                    Address Line 1
                  </label>
                  <input
                    id="chk-line1"
                    type="text"
                    required
                    minLength={4}
                    className="cq-input"
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                  />
                </div>

                <div className="cq-field">
                  <label htmlFor="chk-line2" className="cq-label">
                    Address Line 2 (Optional)
                  </label>
                  <input
                    id="chk-line2"
                    type="text"
                    className="cq-input"
                    value={line2}
                    onChange={(e) => setLine2(e.target.value)}
                  />
                </div>

                <div className="cq-grid-3">
                  <div className="cq-field">
                    <label htmlFor="chk-city" className="cq-label">
                      City
                    </label>
                    <input
                      id="chk-city"
                      type="text"
                      required
                      className="cq-input"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </div>
                  <div className="cq-field">
                    <label htmlFor="chk-state" className="cq-label">
                      State
                    </label>
                    <input
                      id="chk-state"
                      type="text"
                      required
                      className="cq-input"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                    />
                  </div>
                  <div className="cq-field">
                    <label htmlFor="chk-pin" className="cq-label">
                      PIN Code
                    </label>
                    <input
                      id="chk-pin"
                      type="text"
                      required
                      minLength={4}
                      className="cq-input"
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Payment Gateway Choice (Hosted SAQ-A Redirect Only) */}
            <div style={{ display: "grid", gap: 8 }}>
              <span className="cq-label">Hosted Payment Method</span>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="cq-pill-btn"
                  aria-pressed={gateway === "STRIPE"}
                  onClick={() => setGateway("STRIPE")}
                >
                  Stripe Hosted Checkout
                </button>
                <button
                  type="button"
                  className="cq-pill-btn"
                  aria-pressed={gateway === "RAZORPAY"}
                  onClick={() => setGateway("RAZORPAY")}
                >
                  Razorpay Payment Link (UPI / Cards)
                </button>
              </div>
            </div>

      <DemoNotice variant="payment" />
            <button
              type="submit"
              className="cq-btn cq-btn--stitch"
              disabled={submitting || cart.items.length === 0}
            >
              {submitting ? <MiniSpinner dark /> : null}
              <span>Reserve Pieces &amp; Proceed to Payment</span>
            </button>
          </form>
        )}
      </div>

      {/* Right Column: Server-Consistent INR Summary */}
      <aside className="cq-card cq-card--stitched" style={{ position: "sticky", top: 96 }}>
        <h2 className="cq-h3" style={{ marginBottom: 16 }}>
          Order Summary
        </h2>

        {financials ? (
          <div>
            <div className="cq-summary-line">
              <span className="cq-small">Pieces Subtotal</span>
              <span>{formatInr(financials.subtotalAmount)}</span>
            </div>
            <div className="cq-summary-line">
              <span className="cq-small">
                {selectedPkg ? selectedPkg.name : "Standard Wrap"}
              </span>
              <span>
                {Number.parseFloat(financials.packagingPrice) === 0
                  ? "Free"
                  : formatInr(financials.packagingPrice)}
              </span>
            </div>
            <div className="cq-summary-line">
              <span className="cq-small">Estimated GST ({financials.taxRateLocked}%)</span>
              <span>{formatInr(financials.taxAmount)}</span>
            </div>
            <div className="cq-summary-total">
              <span>Total (INR)</span>
              <span>{formatInr(financials.totalAmount)}</span>
            </div>
          </div>
        ) : (
          <p className="cq-small">Add handcrafted pieces to calculate your INR total.</p>
        )}

        <p className="cq-small" style={{ marginTop: 18, marginBottom: 0 }}>
          Final INR prices and GST are computed authoritatively on our server. Card and UPI
          details are handled exclusively on Stripe or Razorpay hosted pages.
        </p>
      </aside>
    </div>
  );
}