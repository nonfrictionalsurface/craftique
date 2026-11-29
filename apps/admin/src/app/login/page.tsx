"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { adminApi } from "@/lib/admin-api";

type Step = "PASSWORD" | "ENROLL_2FA" | "VERIFY_TOTP" | "RECOVERY" | "BACKUP_CODES";

export default function AdminLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("PASSWORD");
  const [email, setEmail] = useState("owner@craftique.com");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [backupCode, setBackupCode] = useState("");
  const [enrollData, setEnrollData] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi<{ nextStep: "ENROLL_2FA" | "VERIFY_TOTP" }>("/admin/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (res.data.nextStep === "ENROLL_2FA") {
        const stage = await adminApi<{ secret: string; otpauthUri: string }>("/admin/2fa/enroll", {
          method: "POST",
          body: JSON.stringify({}),
        });
        setEnrollData(stage.data);
        setStep("ENROLL_2FA");
      } else {
        setStep("VERIFY_TOTP");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi<{ totpEnabled: boolean; backupCodes: string[] }>(
        "/admin/2fa/enroll",
        {
          method: "POST",
          body: JSON.stringify({ code: totpCode.trim() }),
        }
      );
      setBackupCodes(res.data.backupCodes);
      setStep("BACKUP_CODES");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid 6-digit TOTP code.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminApi("/admin/login/verify", {
        method: "POST",
        body: JSON.stringify({ code: totpCode.trim() }),
      });
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminApi("/admin/login/recovery", {
        method: "POST",
        body: JSON.stringify({ backupCode: backupCode.trim() }),
      });
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid recovery code.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-login-page">
      <div className="adm-card adm-card--stitched adm-login-box">
        <p className="adm-eyebrow">Craftique Studio &middot; L2 Access</p>
        <h1 className="adm-h1" style={{ marginBottom: 8 }}>
          {step === "PASSWORD" && "Admin Sign In"}
          {step === "ENROLL_2FA" && "First-Run 2FA Setup"}
          {step === "VERIFY_TOTP" && "Two-Factor Check"}
          {step === "RECOVERY" && "Backup Recovery Code"}
          {step === "BACKUP_CODES" && "Save Your Backup Codes"}
        </h1>
        <p className="adm-muted" style={{ marginTop: 0, marginBottom: 20 }}>
          {step === "PASSWORD" && "Enter your founder credentials to begin two-factor verification."}
          {step === "ENROLL_2FA" && "Add this TOTP secret to your authenticator app and enter the 6-digit code."}
          {step === "VERIFY_TOTP" && "Enter the current 6-digit code from your authenticator app."}
          {step === "RECOVERY" && "Use one of your single-use 64-bit backup codes."}
          {step === "BACKUP_CODES" && "These 10 codes are shown once. Store them securely offline."}
        </p>

        {error && (
          <div className="adm-alert" style={{ marginBottom: 16 }}>
            <span>{error}</span>
          </div>
        )}

        {step === "PASSWORD" && (
          <form onSubmit={handlePasswordSubmit} style={{ display: "grid", gap: 14 }}>
            <div className="adm-field">
              <label htmlFor="adm-email" className="adm-label">Admin Email</label>
              <input
                id="adm-email"
                type="email"
                required
                className="adm-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="adm-field">
              <label htmlFor="adm-pass" className="adm-label">Password</label>
              <input
                id="adm-pass"
                type="password"
                required
                className="adm-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
              <Lock size={14} />
              <span>{busy ? "Checking…" : "Continue to 2FA"}</span>
            </button>
          </form>
        )}

        {step === "ENROLL_2FA" && enrollData && (
          <form onSubmit={handleConfirmEnrollment} style={{ display: "grid", gap: 14 }}>
            <div className="adm-alert adm-alert--warn" style={{ flexDirection: "column", gap: 8 }}>
              <span className="adm-label">Authenticator Secret (Base32)</span>
              <code style={{ fontFamily: "var(--cq-mono)", wordBreak: "break-all", fontSize: 13.5 }}>
                {enrollData.secret}
              </code>
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                onClick={() => void navigator.clipboard.writeText(enrollData.secret)}
              >
                <Copy size={12} />
                <span>Copy Secret</span>
              </button>
            </div>
            <div className="adm-field">
              <label htmlFor="enroll-code" className="adm-label">Confirm 6-Digit Code</label>
              <input
                id="enroll-code"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                className="adm-input"
                placeholder="123456"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
              <ShieldCheck size={14} />
              <span>{busy ? "Activating…" : "Activate 2FA & Sign In"}</span>
            </button>
          </form>
        )}

        {step === "VERIFY_TOTP" && (
          <form onSubmit={handleVerifyTotp} style={{ display: "grid", gap: 14 }}>
            <div className="adm-field">
              <label htmlFor="verify-code" className="adm-label">6-Digit TOTP Code</label>
              <input
                id="verify-code"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                className="adm-input"
                placeholder="123456"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
              <ShieldCheck size={14} />
              <span>{busy ? "Verifying…" : "Verify & Open Studio"}</span>
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--sm"
              onClick={() => {
                setError(null);
                setStep("RECOVERY");
              }}
            >
              <KeyRound size={13} />
              <span>Use Backup Recovery Code</span>
            </button>
          </form>
        )}

        {step === "RECOVERY" && (
          <form onSubmit={handleRecoverySubmit} style={{ display: "grid", gap: 14 }}>
            <div className="adm-field">
              <label htmlFor="rec-code" className="adm-label">Single-Use Backup Code</label>
              <input
                id="rec-code"
                type="text"
                required
                className="adm-input"
                placeholder="XXXX-XXXX-XXXX-XXXX"
                value={backupCode}
                onChange={(e) => setBackupCode(e.target.value)}
              />
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
              <span>{busy ? "Checking…" : "Recover Access"}</span>
            </button>
            <button type="button" className="adm-btn adm-btn--sm" onClick={() => setStep("VERIFY_TOTP")}>
              Back to TOTP
            </button>
          </form>
        )}

        {step === "BACKUP_CODES" && (
          <div style={{ display: "grid", gap: 16 }}>
            <div className="adm-codes-grid">
              {backupCodes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                onClick={() => void navigator.clipboard.writeText(backupCodes.join("\n"))}
              >
                <Copy size={13} />
                <span>Copy All</span>
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                style={{ flex: 1 }}
                onClick={() => router.replace("/")}
              >
                I Saved These — Enter Studio
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}