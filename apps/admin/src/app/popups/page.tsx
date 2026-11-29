"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Megaphone, Plus, Power, Trash2 } from "lucide-react";
import { adminApi, toEtag } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

type PopupArchetype =
  | "SPLIT_EDITORIAL_MODAL"
  | "FULL_BLEED_SPOTLIGHT"
  | "FLOATING_CORNER_CARD"
  | "COUNTDOWN_DROP_REVEAL"
  | "ANNOUNCEMENT_RIBBON"
  | "CUSTOM_COMMISSION_PROMPT";

type PopupMotion =
  | "FADE_SCALE"
  | "SLIDE_UP"
  | "CURTAIN_REVEAL"
  | "BLUR_GLASS"
  | "SPRING_CARD";

interface AdminPopup {
  id: string;
  name: string;
  archetype: PopupArchetype;
  motionPreset: PopupMotion;
  headline: string;
  bodyHtmlSanitized: string;
  badgeText: string | null;
  primaryCtaLabel: string;
  primaryCtaPath: string;
  audience: "ALL" | "GUEST_ONLY" | "REGISTERED_ONLY";
  frequencyCap: "ONCE_PER_SESSION" | "ONCE_EVERY_N_DAYS" | "ONCE_EVER";
  priority: number;
  isActive: boolean;
  updatedAt: string;
}

export default function AdminPopupsPage() {
  const [popups, setPopups] = useState<AdminPopup[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);

  // Composer Form State
  const [name, setName] = useState("Autumn Small-Batch Drop");
  const [archetype, setArchetype] = useState<PopupArchetype>("FLOATING_CORNER_CARD");
  const [motionPreset, setMotionPreset] = useState<PopupMotion>("SLIDE_UP");
  const [badgeText, setBadgeText] = useState("New Batch");
  const [headline, setHeadline] = useState("Three new linen hoops just left the workbench.");
  const [bodyHtml, setBodyHtml] = useState("<p>Hand-stitched in small batches with natural fibres and antique gold beads.</p>");
  const [ctaLabel, setCtaLabel] = useState("Explore Collection");
  const [ctaPath, setCtaPath] = useState("/products");
  const [surfaceColor, setSurfaceColor] = useState("#FFFDFB");
  const [textColor, setTextColor] = useState("#76565B");
  const [accentColor, setAccentColor] = useState("#A8626E");
  const [triggerType, setTriggerType] = useState<"LANDING" | "DELAY_SECONDS" | "SCROLL_DEPTH_PCT" | "EXIT_INTENT">("DELAY_SECONDS");
  const [delaySeconds, setDelaySeconds] = useState("4");
  const [scrollDepthPct, setScrollDepthPct] = useState("40");
  const [includeRoutes, setIncludeRoutes] = useState("/, /products");
  const [audience, setAudience] = useState<"ALL" | "GUEST_ONLY" | "REGISTERED_ONLY">("ALL");
  const [frequencyCap, setFrequencyCap] = useState<"ONCE_PER_SESSION" | "ONCE_EVERY_N_DAYS" | "ONCE_EVER">("ONCE_PER_SESSION");
  const [priority, setPriority] = useState("10");

  const loadPopups = useCallback(async () => {
    try {
      const res = await adminApi<AdminPopup[]>("/admin/popups");
      setPopups(res.data);
    } catch {
      // AdminShell handles 401 redirect
    }
  }, []);

  useEffect(() => {
    void loadPopups();
  }, [loadPopups]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ctaPath.startsWith("/") || ctaPath.startsWith("//")) {
      setError("Primary CTA path must be a relative storefront route starting with / (open redirects blocked).");
      return;
    }

    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const include = includeRoutes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const triggerRulesJson =
        triggerType === "DELAY_SECONDS"
          ? { type: triggerType, delaySeconds: Math.max(1, Number.parseInt(delaySeconds, 10) || 4) }
          : triggerType === "SCROLL_DEPTH_PCT"
            ? { type: triggerType, scrollDepthPct: Math.min(100, Math.max(5, Number.parseInt(scrollDepthPct, 10) || 40)) }
            : { type: triggerType };

      const res = await adminApi("/admin/popups", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          archetype,
          motionPreset,
          headline: headline.trim(),
          bodyHtml: bodyHtml.trim(),
          ...(badgeText.trim() ? { badgeText: badgeText.trim() } : {}),
          primaryCtaLabel: ctaLabel.trim(),
          primaryCtaPath: ctaPath.trim(),
          styleTokensJson: {
            surfaceColor,
            textColor,
            accentColor,
            backdropBlur: "SUBTLE",
            radiusScale: "SOFT",
          },
          triggerRulesJson,
          targetRoutesJson: {
            include: include.length > 0 ? include : ["/"],
            exclude: [],
          },
          audience,
          frequencyCap,
          priority: Number.parseInt(priority, 10) || 10,
          isActive: true,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback("Popup campaign published & sanitized via POPUP_SANITIZE_PROFILE.");
      await loadPopups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create popup campaign.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (popup: AdminPopup) => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/popups/${popup.id}`, {
        method: "PUT",
        ifMatch: toEtag(popup.updatedAt),
        body: JSON.stringify({ isActive: !popup.isActive }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback(`Campaign "${popup.name}" ${popup.isActive ? "paused" : "activated"}.`);
      await loadPopups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not toggle popup status.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (popup: AdminPopup) => {
    if (!window.confirm(`Delete popup campaign "${popup.name}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/popups/${popup.id}`, {
        method: "DELETE",
        ifMatch: toEtag(popup.updatedAt),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback(`Deleted "${popup.name}".`);
      await loadPopups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete popup.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell cacheWarning={cacheWarning} onClearWarning={() => setCacheWarning(null)}>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">Lazy Storefront Engine (&lt; 15 KB)</p>
          <h1 className="adm-h1">Creative Popup Composer</h1>
        </div>
      </div>

      {error && <div className="adm-alert" style={{ marginBottom: 16 }}><span>{error}</span></div>}
      {feedback && <div className="adm-alert adm-alert--ok" style={{ marginBottom: 16 }}><span>{feedback}</span></div>}

      {/* Existing Campaigns */}
      <div className="adm-card" style={{ marginBottom: 24 }}>
        <h2 className="adm-h2" style={{ marginBottom: 14 }}>Campaigns ({popups.length})</h2>
        {popups.length === 0 ? (
          <p className="adm-muted" style={{ margin: 0 }}>No popup campaigns created yet.</p>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Archetype &amp; Motion</th>
                  <th>CTA &amp; Audience</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {popups.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong style={{ fontFamily: "var(--cq-serif)" }}>{p.name}</strong>
                      <div className="adm-muted">{p.headline}</div>
                    </td>
                    <td>
                      <span className="adm-badge">{p.archetype.replace(/_/g, " ")}</span>
                      <div className="adm-muted" style={{ marginTop: 4 }}>{p.motionPreset} &middot; Priority {p.priority}</div>
                    </td>
                    <td>
                      <code>{p.primaryCtaPath}</code>
                      <div className="adm-muted">{p.audience} &middot; {p.frequencyCap}</div>
                    </td>
                    <td>
                      <span className={p.isActive ? "adm-badge adm-badge--ok" : "adm-badge"}>
                        {p.isActive ? "Active" : "Paused"}
                      </span>
                    </td>
                    <td>
                      <div className="adm-inline-row">
                        <button type="button" className="adm-btn adm-btn--sm" disabled={busy} onClick={() => void handleToggleActive(p)}>
                          <Power size={12} />
                          <span>{p.isActive ? "Pause" : "Activate"}</span>
                        </button>
                        <button type="button" className="adm-btn adm-btn--sm adm-btn--danger" disabled={busy} onClick={() => void handleDelete(p)}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Composer + Live Preview */}
      <div className="adm-studio-split">
        <form className="adm-card" onSubmit={handleCreate} style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Megaphone size={16} />
            <h2 className="adm-h2">Create Campaign</h2>
          </div>

          <div className="adm-grid-2">
            <div className="adm-field">
              <label className="adm-label">Internal Name</label>
              <input className="adm-input" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Badge Text (Optional)</label>
              <input className="adm-input" value={badgeText} onChange={(e) => setBadgeText(e.target.value)} />
            </div>
          </div>

          <div className="adm-grid-2">
            <div className="adm-field">
              <label className="adm-label">Archetype</label>
              <select className="adm-select" value={archetype} onChange={(e) => setArchetype(e.target.value as PopupArchetype)}>
                <option value="FLOATING_CORNER_CARD">Floating Corner Card</option>
                <option value="SPLIT_EDITORIAL_MODAL">Split Editorial Modal</option>
                <option value="FULL_BLEED_SPOTLIGHT">Full Bleed Spotlight</option>
                <option value="ANNOUNCEMENT_RIBBON">Announcement Ribbon</option>
                <option value="COUNTDOWN_DROP_REVEAL">Countdown Drop Reveal</option>
                <option value="CUSTOM_COMMISSION_PROMPT">Custom Commission Prompt</option>
              </select>
            </div>
            <div className="adm-field">
              <label className="adm-label">Motion Preset</label>
              <select className="adm-select" value={motionPreset} onChange={(e) => setMotionPreset(e.target.value as PopupMotion)}>
                <option value="SLIDE_UP">Slide Up</option>
                <option value="FADE_SCALE">Fade Scale</option>
                <option value="CURTAIN_REVEAL">Curtain Reveal</option>
                <option value="BLUR_GLASS">Blur Glass</option>
                <option value="SPRING_CARD">Spring Card</option>
              </select>
            </div>
          </div>

          <div className="adm-field">
            <label className="adm-label">Headline</label>
            <input className="adm-input" required value={headline} onChange={(e) => setHeadline(e.target.value)} />
          </div>

          <div className="adm-field">
            <label className="adm-label">Body Copy (Simple HTML: p, strong, em — links stripped server-side)</label>
            <textarea rows={3} className="adm-textarea" required value={bodyHtml} onChange={(e) => setBodyHtml(e.target.value)} />
          </div>

          <div className="adm-grid-2">
            <div className="adm-field">
              <label className="adm-label">Primary CTA Label</label>
              <input className="adm-input" required value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Relative CTA Path (e.g. /products)</label>
              <input className="adm-input" required value={ctaPath} onChange={(e) => setCtaPath(e.target.value)} />
            </div>
          </div>

          <div className="adm-grid-3">
            <div className="adm-field">
              <label className="adm-label">Surface</label>
              <input type="color" className="adm-color-swatch" style={{ width: "100%" }} value={surfaceColor} onChange={(e) => setSurfaceColor(e.target.value.toUpperCase())} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Text</label>
              <input type="color" className="adm-color-swatch" style={{ width: "100%" }} value={textColor} onChange={(e) => setTextColor(e.target.value.toUpperCase())} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Accent CTA</label>
              <input type="color" className="adm-color-swatch" style={{ width: "100%" }} value={accentColor} onChange={(e) => setAccentColor(e.target.value.toUpperCase())} />
            </div>
          </div>

          <div className="adm-grid-3">
            <div className="adm-field">
              <label className="adm-label">Trigger</label>
              <select className="adm-select" value={triggerType} onChange={(e) => setTriggerType(e.target.value as typeof triggerType)}>
                <option value="LANDING">Immediate Landing</option>
                <option value="DELAY_SECONDS">Delay (Seconds)</option>
                <option value="SCROLL_DEPTH_PCT">Scroll Depth (%)</option>
                <option value="EXIT_INTENT">Exit Intent</option>
              </select>
            </div>
            {triggerType === "DELAY_SECONDS" && (
              <div className="adm-field">
                <label className="adm-label">Delay (s)</label>
                <input className="adm-input" type="number" min={1} max={120} value={delaySeconds} onChange={(e) => setDelaySeconds(e.target.value)} />
              </div>
            )}
            {triggerType === "SCROLL_DEPTH_PCT" && (
              <div className="adm-field">
                <label className="adm-label">Scroll %</label>
                <input className="adm-input" type="number" min={5} max={100} value={scrollDepthPct} onChange={(e) => setScrollDepthPct(e.target.value)} />
              </div>
            )}
            <div className="adm-field">
              <label className="adm-label">Priority</label>
              <input className="adm-input" type="number" min={1} max={100} value={priority} onChange={(e) => setPriority(e.target.value)} />
            </div>
          </div>

          <div className="adm-grid-3">
            <div className="adm-field">
              <label className="adm-label">Include Routes (no /checkout)</label>
              <input className="adm-input" value={includeRoutes} onChange={(e) => setIncludeRoutes(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Audience</label>
              <select className="adm-select" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
                <option value="ALL">All Visitors</option>
                <option value="GUEST_ONLY">Guests Only</option>
                <option value="REGISTERED_ONLY">Signed-In Only</option>
              </select>
            </div>
            <div className="adm-field">
              <label className="adm-label">Frequency Cap</label>
              <select className="adm-select" value={frequencyCap} onChange={(e) => setFrequencyCap(e.target.value as typeof frequencyCap)}>
                <option value="ONCE_PER_SESSION">Once per Session</option>
                <option value="ONCE_EVERY_N_DAYS">Once per Week</option>
                <option value="ONCE_EVER">Once Ever</option>
              </select>
            </div>
          </div>

          <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
            <Plus size={14} />
            <span>{busy ? "Publishing…" : "Publish Popup Campaign"}</span>
          </button>
        </form>

        {/* Live Popup Visual Preview */}
        <aside className="adm-preview-frame">
          <div className="adm-preview-bar">
            <span>Popup Preview</span>
            <span>{archetype.replace(/_/g, " ")}</span>
          </div>
          <div className="adm-preview-canvas" style={{ background: "rgba(74, 49, 53, .14)" }}>
            <div
              style={{
                background: surfaceColor,
                color: textColor,
                borderRadius: 22,
                padding: 24,
                border: "1.5px dashed #D9B8B5",
                boxShadow: "0 28px 46px -24px rgba(74, 49, 53, .45)",
                display: "grid",
                gap: 12,
              }}
            >
              {badgeText && (
                <span className="adm-badge adm-badge--warn" style={{ justifySelf: "start" }}>
                  {badgeText}
                </span>
              )}
              <h3 style={{ margin: 0, fontFamily: "var(--cq-serif)", fontWeight: 400, fontSize: "1.45rem", color: textColor }}>
                {headline || "Popup Headline"}
              </h3>
              <p style={{ margin: 0, fontSize: 14, opacity: 0.9 }}>
                {bodyHtml.replace(/<[^>]+>/g, "")}
              </p>
              <div style={{ paddingTop: 4 }}>
                <span
                  style={{
                    display: "inline-block",
                    padding: "10px 18px",
                    borderRadius: 999,
                    background: accentColor,
                    color: "#FFFDFB",
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: ".14em",
                    textTransform: "uppercase",
                  }}
                >
                  {ctaLabel || "Explore"}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </AdminShell>
  );
}