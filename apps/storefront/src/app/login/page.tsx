"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Mail, Sparkles } from "lucide-react";
import { clientApi } from "@/lib/api";
import { MiniSpinner } from "@/components/BrandLoaders";
import { DemoNotice } from "@/components/DemoNotice";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [demoVerifyPath, setDemoVerifyPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "oauth_failed") {
      setError("Google sign-in session expired. Please try signing in again.");
    }
  }, []);

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setDemoVerifyPath(null);
    try {
      const res = await clientApi<{ message: string; demoVerifyPath?: string }>(
        "/auth/magic-link",
        {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            ...(name.trim() ? { name: name.trim() } : {}),
          }),
        }
      );
      setSentMessage(res.data.message);
      if (res.data.demoVerifyPath) {
        setDemoVerifyPath(res.data.demoVerifyPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send sign-in link.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-auth-shell cq-card cq-card--stitched">
          <p className="cq-eyebrow">Customer Sign In</p>
          <h1 className="cq-h2" style={{ marginBottom: 10 }}>
            Welcome back to <em>Craftique.</em>
          </h1>
          <p className="cq-small" style={{ marginBottom: 24 }}>
            Sign in without passwords. Any guest orders placed with the same email are automatically
            claimed into your account.
          </p>

          {sentMessage ? (
            <div className="cq-alert cq-alert--sage" style={{ flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Sparkles size={18} />
                <strong>{demoVerifyPath ? "Demo sign-in link ready" : "Check your inbox"}</strong>
              </div>
              <p style={{ margin: 0 }}>{sentMessage}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                {demoVerifyPath && (
                  <a href={demoVerifyPath} className="cq-btn cq-btn--stitch cq-btn--sm">
                    <span>Complete Demo Sign-In</span>
                    <ArrowRight size={14} />
                  </a>
                )}
                <button
                  type="button"
                  className="cq-btn cq-btn--soft cq-btn--sm"
                  onClick={() => {
                    setSentMessage(null);
                    setDemoVerifyPath(null);
                  }}
                >
                  Use a different email
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleMagicLink} style={{ display: "grid", gap: 16 }}>
              {error && (
                <div className="cq-alert">
                  <span>{error}</span>
                </div>
              )}

              <div className="cq-field">
                <label htmlFor="login-email" className="cq-label">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  className="cq-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="cq-field">
                <label htmlFor="login-name" className="cq-label">
                  Your Name (Optional, for new accounts)
                </label>
                <input
                  id="login-name"
                  type="text"
                  maxLength={120}
                  className="cq-input"
                  placeholder="Meera"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <DemoNotice variant="signup" />
              <button type="submit" className="cq-btn cq-btn--stitch" disabled={submitting}>
                {submitting ? <MiniSpinner dark /> : <Mail size={15} />}
                <span>Send Magic Sign-In Link</span>
              </button>
            </form>
          )}

          <div className="cq-divider-or">Or</div>

          <a
            href="/api/v1/auth/google/start"
            className="cq-btn cq-btn--soft"
            style={{ width: "100%" }}
          >
            Continue with Google (Demo Account)
          </a>

          <p className="cq-small" style={{ marginTop: 22, marginBottom: 0, textAlign: "center" }}>
            Looking for a guest parcel?{" "}
            <Link href="/track" style={{ textDecoration: "underline", color: "var(--cq-rose-deep)" }}>
              Track without signing in
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
