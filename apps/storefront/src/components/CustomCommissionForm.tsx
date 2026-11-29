"use client";
import { DemoNotice } from "@/components/DemoNotice";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Send } from "lucide-react";
import { clientApi } from "@/lib/api";
import { MiniSpinner } from "./BrandLoaders";

export function CustomCommissionForm({
  portfolioItemId,
}: {
  portfolioItemId?: string;
}) {
  const [signedIn, setSignedIn] = useState(false);
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [referenceUrl, setReferenceUrl] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        await clientApi("/auth/me");
        setSignedIn(true);
      } catch {
        setSignedIn(false);
      }
    })();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await clientApi<{ id: string }>("/custom-requests", {
        method: "POST",
        body: JSON.stringify({
          ...(portfolioItemId ? { portfolioItemId } : {}),
          ...(!signedIn ? { customerEmail: customerEmail.trim() } : {}),
          ...(!signedIn && customerName.trim() ? { customerName: customerName.trim() } : {}),
          referenceUrl: referenceUrl.trim(),
          description: description.trim(),
          turnstileToken: "dev-storefront-turnstile-token",
        }),
      });
      setSubmittedId(res.data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit commission request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedId) {
    return (
      <div className="cq-card cq-card--stitched" style={{ textAlign: "center", padding: 48 }}>
        <div
          style={{
            width: 58,
            height: 58,
            borderRadius: "50%",
            margin: "0 auto 16px",
            background: "var(--cq-sage-soft)",
            color: "var(--cq-sage-deep)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <CheckCircle2 size={26} />
        </div>
        <h2 className="cq-h2" style={{ marginBottom: 10 }}>
          Your sketch notes are with our studio.
        </h2>
        <p className="cq-lead" style={{ marginBottom: 24 }}>
          We review every custom request personally and send a clear, tax-locked quote within 24–48
          hours.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          <Link href="/account" className="cq-btn cq-btn--stitch">
            View in Account
          </Link>
          <Link href="/portfolio" className="cq-btn cq-btn--soft">
            Browse Portfolio
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form className="cq-card cq-card--stitched" onSubmit={handleSubmit} style={{ display: "grid", gap: 18 }}>
      {error && (
        <div className="cq-alert">
          <span>{error}</span>
        </div>
      )}

      {!signedIn && (
        <div className="cq-grid-2">
          <div className="cq-field">
            <label htmlFor="com-email" className="cq-label">
              Your Email
            </label>
            <input
              id="com-email"
              type="email"
              required
              className="cq-input"
              placeholder="you@example.com"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
            />
          </div>
          <div className="cq-field">
            <label htmlFor="com-name" className="cq-label">
              Your Name
            </label>
            <input
              id="com-name"
              type="text"
              className="cq-input"
              placeholder="Aarav"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>
        </div>
      )}

      <div className="cq-field">
        <label htmlFor="com-url" className="cq-label">
          Reference Link (Google Drive, Dropbox, Imgur, Pinterest, or Behance)
        </label>
        <input
          id="com-url"
          type="url"
          required
          className="cq-input"
          placeholder="https://drive.google.com/file/d/..."
          value={referenceUrl}
          onChange={(e) => setReferenceUrl(e.target.value)}
        />
      </div>

      <div className="cq-field">
        <label htmlFor="com-desc" className="cq-label">
          Tell Us About the Piece (Dimensions, Colours, Occasion)
        </label>
        <textarea
          id="com-desc"
          rows={5}
          required
          minLength={10}
          className="cq-textarea"
          placeholder="Share the dimensions, fabric or paper preference, initials, and target date…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div>
      <DemoNotice variant="payment" />
        <button type="submit" className="cq-btn cq-btn--stitch" disabled={submitting}>
          {submitting ? <MiniSpinner dark /> : <Send size={15} />}
          <span>Send Commission Request</span>
        </button>
      </div>
    </form>
  );
}