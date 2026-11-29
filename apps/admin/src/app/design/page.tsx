"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Palette, RotateCcw, Save, ShieldAlert } from "lucide-react";
import { getContrastRatio, meetsWcagTextAA, meetsWcagUiAA } from "@craftique/shared";
import { adminApi, toEtag } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

interface ThemeTokens {
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  textColor: string;
  mutedColor: string;
  borderColor: string;
  accentColor: string;
  displayFont: "Georgia" | "Playfair Display" | "Inter" | "Roboto";
  bodyFont: "Trebuchet MS" | "Inter" | "Roboto" | "Playfair Display";
  radiusScale: "SHARP" | "SOFT" | "PILL";
  elevationStyle: "FLAT" | "SUBTLE" | "EDITORIAL";
}

interface ThemeRecord {
  id: string;
  layoutStyle: "CLASSIC" | "MINIMAL" | "GRID";
  headerVariant: string;
  heroVariant: string;
  tokensJson: ThemeTokens;
  updatedAt: string;
}

const BRAND_V1_PRESET: Omit<ThemeRecord, "id" | "updatedAt"> = {
  layoutStyle: "CLASSIC",
  headerVariant: "CENTERED",
  heroVariant: "EDITORIAL_SPLIT",
  tokensJson: {
    primaryColor: "#76565B",
    secondaryColor: "#5F6F57",
    surfaceColor: "#FBF6F2",
    textColor: "#76565B",
    mutedColor: "#85666A",
    borderColor: "#D9B8B5",
    accentColor: "#A8626E",
    displayFont: "Georgia",
    bodyFont: "Trebuchet MS",
    radiusScale: "SOFT",
    elevationStyle: "EDITORIAL",
  },
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

const COLOR_FIELDS: Array<{ key: keyof ThemeTokens; label: string }> = [
  { key: "surfaceColor", label: "Surface (Canvas)" },
  { key: "textColor", label: "Primary Text (4.5:1)" },
  { key: "primaryColor", label: "Primary CTA (3.0:1)" },
  { key: "secondaryColor", label: "Secondary (3.0:1)" },
  { key: "accentColor", label: "Accent (3.0:1)" },
  { key: "mutedColor", label: "Muted Copy" },
  { key: "borderColor", label: "Stitch / Border" },
];

export default function AdminDesignStudioPage() {
  const [layoutStyle, setLayoutStyle] = useState<"CLASSIC" | "MINIMAL" | "GRID">("CLASSIC");
  const [headerVariant, setHeaderVariant] = useState("CENTERED");
  const [heroVariant, setHeroVariant] = useState("EDITORIAL_SPLIT");
  const [tokens, setTokens] = useState<ThemeTokens>(BRAND_V1_PRESET.tokensJson);
  const [etag, setEtag] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);

  const loadTheme = useCallback(async () => {
    try {
      let res;
      try {
        res = await adminApi<ThemeRecord>("/admin/theme");
      } catch {
        res = await adminApi<ThemeRecord>("/theme");
      }
      const d = res.data;
      setLayoutStyle(d.layoutStyle);
      setHeaderVariant(d.headerVariant);
      setHeroVariant(d.heroVariant);
      setTokens(d.tokensJson);
      setEtag(res.etag ?? (d.updatedAt ? toEtag(d.updatedAt) : null));
    } catch {
      // AdminShell handles auth redirect
    }
  }, []);

  useEffect(() => {
    void loadTheme();
  }, [loadTheme]);

  const wcagChecks = useMemo(() => {
    const valid =
      HEX_RE.test(tokens.surfaceColor) &&
      HEX_RE.test(tokens.textColor) &&
      HEX_RE.test(tokens.primaryColor) &&
      HEX_RE.test(tokens.secondaryColor) &&
      HEX_RE.test(tokens.accentColor);
    if (!valid) return [];

    return [
      {
        label: "Body Text on Surface",
        fg: tokens.textColor,
        bg: tokens.surfaceColor,
        ratio: getContrastRatio(tokens.textColor, tokens.surfaceColor),
        pass: meetsWcagTextAA(tokens.textColor, tokens.surfaceColor),
        req: "4.5:1 AA",
      },
      {
        label: "Primary UI on Surface",
        fg: tokens.primaryColor,
        bg: tokens.surfaceColor,
        ratio: getContrastRatio(tokens.primaryColor, tokens.surfaceColor),
        pass: meetsWcagUiAA(tokens.primaryColor, tokens.surfaceColor),
        req: "3.0:1 UI",
      },
      {
        label: "Secondary UI on Surface",
        fg: tokens.secondaryColor,
        bg: tokens.surfaceColor,
        ratio: getContrastRatio(tokens.secondaryColor, tokens.surfaceColor),
        pass: meetsWcagUiAA(tokens.secondaryColor, tokens.surfaceColor),
        req: "3.0:1 UI",
      },
      {
        label: "Accent UI on Surface",
        fg: tokens.accentColor,
        bg: tokens.surfaceColor,
        ratio: getContrastRatio(tokens.accentColor, tokens.surfaceColor),
        pass: meetsWcagUiAA(tokens.accentColor, tokens.surfaceColor),
        req: "3.0:1 UI",
      },
    ];
  }, [tokens]);

  const allPass = wcagChecks.length > 0 && wcagChecks.every((c) => c.pass);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allPass) {
      setError("Resolve WCAG 2.1 AA contrast failures before publishing to the storefront.");
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminApi<ThemeRecord>("/admin/theme", {
        method: "PUT",
        ...(etag ? { ifMatch: etag } : {}),
        body: JSON.stringify({
          layoutStyle,
          headerVariant,
          heroVariant,
          tokensJson: tokens,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setEtag(res.etag ?? (res.data?.updatedAt ? toEtag(res.data.updatedAt) : etag));
      setFeedback("Design tokens saved & storefront cache revalidated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save theme.");
    } finally {
      setBusy(false);
    }
  };

  const applyBrandPreset = () => {
    setLayoutStyle(BRAND_V1_PRESET.layoutStyle);
    setHeaderVariant(BRAND_V1_PRESET.headerVariant);
    setHeroVariant(BRAND_V1_PRESET.heroVariant);
    setTokens({ ...BRAND_V1_PRESET.tokensJson });
    setError(null);
    setFeedback("Loaded Craftique Brand Identity v1.0 preset (click Publish to save).");
  };

  const previewRadius =
    tokens.radiusScale === "SHARP" ? "8px" : tokens.radiusScale === "PILL" ? "30px" : "22px";
  const previewSerif =
    tokens.displayFont === "Georgia" || tokens.displayFont === "Playfair Display"
      ? "Georgia, 'Times New Roman', serif"
      : "'Trebuchet MS', Arial, sans-serif";
  const previewSans =
    tokens.bodyFont === "Playfair Display"
      ? "Georgia, 'Times New Roman', serif"
      : "'Trebuchet MS', 'Segoe UI', Arial, sans-serif";

  return (
    <AdminShell cacheWarning={cacheWarning} onClearWarning={() => setCacheWarning(null)}>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">WCAG 2.1 AA Enforced</p>
          <h1 className="adm-h1">Storefront Design Studio</h1>
        </div>
        <button type="button" className="adm-btn adm-btn--sm" onClick={applyBrandPreset}>
          <RotateCcw size={13} />
          <span>Reset to Brand v1.0</span>
        </button>
      </div>

      {error && <div className="adm-alert" style={{ marginBottom: 16 }}><span>{error}</span></div>}
      {feedback && <div className="adm-alert adm-alert--ok" style={{ marginBottom: 16 }}><span>{feedback}</span></div>}

      <div className="adm-studio-split">
        <form className="adm-card" onSubmit={handleSave} style={{ display: "grid", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Palette size={17} />
            <h2 className="adm-h2">Tokens &amp; Typography</h2>
          </div>

          <div className="adm-grid-3">
            <div className="adm-field">
              <label className="adm-label">Layout Style</label>
              <select
                className="adm-select"
                value={layoutStyle}
                onChange={(e) => setLayoutStyle(e.target.value as "CLASSIC" | "MINIMAL" | "GRID")}
              >
                <option value="CLASSIC">Classic Editorial</option>
                <option value="MINIMAL">Minimal</option>
                <option value="GRID">Gallery Grid</option>
              </select>
            </div>
            <div className="adm-field">
              <label className="adm-label">Display Font</label>
              <select
                className="adm-select"
                value={tokens.displayFont}
                onChange={(e) =>
                  setTokens((t) => ({ ...t, displayFont: e.target.value as ThemeTokens["displayFont"] }))
                }
              >
                <option value="Georgia">Georgia (Brand v1.0)</option>
                <option value="Playfair Display">Playfair Display</option>
                <option value="Inter">Inter</option>
                <option value="Roboto">Roboto</option>
              </select>
            </div>
            <div className="adm-field">
              <label className="adm-label">Body Font</label>
              <select
                className="adm-select"
                value={tokens.bodyFont}
                onChange={(e) =>
                  setTokens((t) => ({ ...t, bodyFont: e.target.value as ThemeTokens["bodyFont"] }))
                }
              >
                <option value="Trebuchet MS">Trebuchet MS (Brand v1.0)</option>
                <option value="Inter">Inter</option>
                <option value="Roboto">Roboto</option>
                <option value="Playfair Display">Playfair Display</option>
              </select>
            </div>
          </div>

          <div className="adm-grid-2">
            <div className="adm-field">
              <label className="adm-label">Corner Radius Scale</label>
              <select
                className="adm-select"
                value={tokens.radiusScale}
                onChange={(e) =>
                  setTokens((t) => ({ ...t, radiusScale: e.target.value as ThemeTokens["radiusScale"] }))
                }
              >
                <option value="SHARP">Sharp (8px)</option>
                <option value="SOFT">Soft (24px)</option>
                <option value="PILL">Pill (32px)</option>
              </select>
            </div>
            <div className="adm-field">
              <label className="adm-label">Elevation Style</label>
              <select
                className="adm-select"
                value={tokens.elevationStyle}
                onChange={(e) =>
                  setTokens((t) => ({ ...t, elevationStyle: e.target.value as ThemeTokens["elevationStyle"] }))
                }
              >
                <option value="FLAT">Flat</option>
                <option value="SUBTLE">Subtle</option>
                <option value="EDITORIAL">Editorial</option>
              </select>
            </div>
          </div>

          <div className="adm-color-grid">
            {COLOR_FIELDS.map((field) => {
              const value = tokens[field.key] as string;
              return (
                <div key={field.key} className="adm-field">
                  <label className="adm-label">{field.label}</label>
                  <div className="adm-color-row">
                    <input
                      type="color"
                      className="adm-color-swatch"
                      value={HEX_RE.test(value) ? value : "#76565B"}
                      onChange={(e) =>
                        setTokens((t) => ({ ...t, [field.key]: e.target.value.toUpperCase() }))
                      }
                    />
                    <input
                      type="text"
                      className="adm-input"
                      style={{ fontFamily: "var(--cq-mono)" }}
                      value={value}
                      onChange={(e) =>
                        setTokens((t) => ({ ...t, [field.key]: e.target.value.toUpperCase() }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Real-Time WCAG 2.1 AA Contrast Matrix */}
          <div style={{ display: "grid", gap: 10 }}>
            <span className="adm-label">Live WCAG 2.1 AA Gate</span>
            <div className="adm-wcag-list">
              {wcagChecks.map((chk) => (
                <div key={chk.label} className="adm-wcag-row">
                  <span className="adm-wcag-chip">
                    <span
                      className="adm-wcag-sample"
                      style={{ background: chk.bg, color: chk.fg }}
                    >
                      Aa
                    </span>
                    <span>{chk.label}</span>
                  </span>
                  <span className="adm-wcag-chip">
                    <span className="adm-wcag-ratio">{chk.ratio.toFixed(2)}:1</span>
                    <span className={chk.pass ? "adm-badge adm-badge--ok" : "adm-badge adm-badge--warn"}>
                      {chk.pass ? <Check size={11} /> : <ShieldAlert size={11} />}
                      <span>{chk.pass ? chk.req : `FAIL (${chk.req})`}</span>
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <button type="submit" className="adm-btn adm-btn--primary" disabled={busy || !allPass}>
            <Save size={14} />
            <span>{busy ? "Publishing…" : "Publish Live Storefront Theme"}</span>
          </button>
        </form>

        {/* Live Storefront Card Preview */}
        <aside className="adm-preview-frame">
          <div className="adm-preview-bar">
            <span>Live Storefront Preview</span>
            <span>{layoutStyle}</span>
          </div>
          <div
            className="adm-preview-canvas"
            style={{
              background: tokens.surfaceColor,
              color: tokens.textColor,
              fontFamily: previewSans,
            }}
          >
            <div
              style={{
                padding: 22,
                borderRadius: previewRadius,
                background: "#FFFDFB",
                border: `1.5px dashed ${tokens.borderColor}`,
                display: "grid",
                gap: 12,
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: ".2em",
                  textTransform: "uppercase",
                  color: tokens.secondaryColor,
                }}
              >
                Small-Batch Collection
              </span>
              <h3
                style={{
                  margin: 0,
                  fontFamily: previewSerif,
                  fontWeight: 400,
                  fontSize: "1.65rem",
                  lineHeight: 1.15,
                  color: tokens.textColor,
                }}
              >
                Made slowly, with{" "}
                <em style={{ color: tokens.accentColor, fontStyle: "italic" }}>heart.</em>
              </h3>
              <p style={{ margin: 0, fontSize: 14, color: tokens.mutedColor }}>
                Wild Rose Four-Petal Embroidery Hoop on unbleached Belgian linen.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", paddingTop: 6 }}>
                <span
                  style={{
                    padding: "10px 18px",
                    borderRadius: 999,
                    background: tokens.primaryColor,
                    color: tokens.surfaceColor,
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: ".14em",
                    textTransform: "uppercase",
                  }}
                >
                  Add to Basket
                </span>
                <span
                  style={{
                    padding: "10px 16px",
                    borderRadius: 999,
                    border: `1.5px solid ${tokens.accentColor}`,
                    color: tokens.accentColor,
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: ".14em",
                    textTransform: "uppercase",
                  }}
                >
                  Commission
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </AdminShell>
  );
}