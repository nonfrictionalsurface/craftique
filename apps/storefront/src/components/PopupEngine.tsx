"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { clientApi } from "@/lib/api";
import type { ActivePopupCampaign } from "@/lib/types";
import { BrandLogo } from "./BrandLogo";

const CDN = process.env.NEXT_PUBLIC_CDN_BASE_URL ?? "https://cdn.craftique.com";
const BLOCKED_PREFIXES = ["/checkout", "/auth", "/impersonate"];

function matchesRoute(pathname: string, rules: { include: string[]; exclude: string[] }): boolean {
  if (BLOCKED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return false;
  }
  const match = (pattern: string) =>
    pattern === "*" || pattern === pathname || (pattern.endsWith("*") && pathname.startsWith(pattern.slice(0, -1)));
  if (rules.exclude.some(match)) return false;
  return rules.include.length === 0 || rules.include.some(match);
}

function isFrequencyEligible(c: ActivePopupCampaign): boolean {
  try {
    const key = `cq_pop_seen_${c.id}`;
    if (c.frequencyCap === "ONCE_PER_SESSION") {
      return !window.sessionStorage.getItem(key);
    }
    const stored = window.localStorage.getItem(key);
    if (!stored) return true;
    if (c.frequencyCap === "ONCE_EVER") return false;
    const elapsedDays = (Date.now() - Number.parseInt(stored, 10)) / (24 * 60 * 60 * 1000);
    return elapsedDays >= 7;
  } catch {
    return false;
  }
}

function markSeen(c: ActivePopupCampaign): void {
  try {
    const key = `cq_pop_seen_${c.id}`;
    if (c.frequencyCap === "ONCE_PER_SESSION") {
      window.sessionStorage.setItem(key, "1");
    } else {
      window.localStorage.setItem(key, String(Date.now()));
    }
  } catch {
    // Ignore private-browsing storage errors
  }
}

export function PopupEngine() {
  const pathname = usePathname();
  const [active, setActive] = useState<ActivePopupCampaign | null>(null);

  const dismiss = useCallback(() => {
    setActive((cur) => {
      if (cur) markSeen(cur);
      return null;
    });
  }, []);

  useEffect(() => {
    if (BLOCKED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
      setActive(null);
      return;
    }

    let cancelled = false;
    let cleanupTrigger: (() => void) | undefined;

    (async () => {
      try {
        const res = await clientApi<ActivePopupCampaign[]>("/popups/active");
        if (cancelled || !res.data.length) return;

        let isRegistered = false;
        try {
          await clientApi("/auth/me");
          isRegistered = true;
        } catch {
          isRegistered = false;
        }

        const candidate = res.data.find((c) => {
          if (!matchesRoute(pathname, c.targetRoutesJson)) return false;
          if (!isFrequencyEligible(c)) return false;
          if (c.audience === "GUEST_ONLY" && isRegistered) return false;
          if (c.audience === "REGISTERED_ONLY" && !isRegistered) return false;
          return true;
        });

        if (!candidate || cancelled) return;

        const reveal = () => {
          if (!cancelled) setActive(candidate);
        };

        const rule = candidate.triggerRulesJson;
        if (rule.type === "LANDING") {
          const t = setTimeout(reveal, 700);
          cleanupTrigger = () => clearTimeout(t);
        } else if (rule.type === "DELAY_SECONDS") {
          const t = setTimeout(reveal, (rule.delaySeconds ?? 4) * 1000);
          cleanupTrigger = () => clearTimeout(t);
        } else if (rule.type === "SCROLL_DEPTH_PCT") {
          const target = rule.scrollDepthPct ?? 40;
          const onScroll = () => {
            const total = document.documentElement.scrollHeight - window.innerHeight;
            if (total > 0 && (window.scrollY / total) * 100 >= target) {
              reveal();
              window.removeEventListener("scroll", onScroll);
            }
          };
          window.addEventListener("scroll", onScroll, { passive: true });
          cleanupTrigger = () => window.removeEventListener("scroll", onScroll);
        } else if (rule.type === "EXIT_INTENT") {
          const onOut = (ev: MouseEvent) => {
            if (ev.clientY <= 4) {
              reveal();
              document.removeEventListener("mouseout", onOut);
            }
          };
          document.addEventListener("mouseout", onOut);
          cleanupTrigger = () => document.removeEventListener("mouseout", onOut);
        }
      } catch {
        // Non-blocking
      }
    })();

    return () => {
      cancelled = true;
      if (cleanupTrigger) cleanupTrigger();
    };
  }, [pathname]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, dismiss]);

  if (!active) return null;

  const st = active.styleTokensJson;
  const radius = st.radiusScale === "SHARP" ? "8px" : st.radiusScale === "PILL" ? "32px" : "24px";
  const boxStyle: React.CSSProperties = {
    background: st.surfaceColor,
    color: st.textColor,
    borderRadius: radius,
  };
  const motionClass = `cq-motion-${active.motionPreset}`;

  // Archetype: ANNOUNCEMENT_RIBBON
  if (active.archetype === "ANNOUNCEMENT_RIBBON") {
    return (
      <aside
        className={`cq-pop-ribbon ${motionClass}`}
        style={{ background: st.surfaceColor, color: st.textColor }}
        role="dialog"
        aria-label={active.headline}
      >
        <div className="cq-pop-ribbon-in">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            {active.badgeText && <span className="cq-tag">{active.badgeText}</span>}
            <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.1rem", fontWeight: 400 }}>
              {active.headline}
            </strong>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Link
              href={active.primaryCtaPath}
              className="cq-btn cq-btn--sm"
              style={{ borderColor: st.accentColor, background: st.accentColor, color: "#FFFDFB" }}
              onClick={dismiss}
            >
              {active.primaryCtaLabel}
            </Link>
            <button type="button" className="cq-icon-btn" aria-label="Close announcement" onClick={dismiss} style={{ padding: 7 }}>
              <X size={15} />
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // Archetype: FLOATING_CORNER_CARD
  if (active.archetype === "FLOATING_CORNER_CARD") {
    return (
      <aside className="cq-pop-floating" role="dialog" aria-label={active.headline}>
        <div className={`cq-pop-box ${motionClass}`} style={boxStyle}>
          <button type="button" className="cq-pop-close" aria-label="Dismiss" onClick={dismiss}>
            <X size={15} />
          </button>
          <div className="cq-pop-content">
            {active.badgeText && <span className="cq-tag" style={{ justifySelf: "start" }}>{active.badgeText}</span>}
            <h2 className="cq-h3" style={{ color: st.textColor }}>{active.headline}</h2>
            <div className="cq-pop-body" dangerouslySetInnerHTML={{ __html: active.bodyHtmlSanitized }} />
            <div className="cq-pop-actions">
              <Link
                href={active.primaryCtaPath}
                className="cq-btn cq-btn--sm"
                style={{ borderColor: st.accentColor, background: st.accentColor, color: "#FFFDFB" }}
                onClick={dismiss}
              >
                {active.primaryCtaLabel}
              </Link>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // Modal Archetypes (SPLIT_EDITORIAL_MODAL, FULL_BLEED_SPOTLIGHT, COUNTDOWN_DROP_REVEAL, CUSTOM_COMMISSION_PROMPT)
  const blurClass =
    st.backdropBlur === "HEAVY"
      ? "cq-pop-backdrop--blur-heavy"
      : st.backdropBlur === "SUBTLE"
        ? "cq-pop-backdrop--blur-subtle"
        : "";
  const isSplit =
    active.archetype === "SPLIT_EDITORIAL_MODAL" ||
    active.archetype === "CUSTOM_COMMISSION_PROMPT";

  return (
    <div
      className={`cq-pop-backdrop ${blurClass}`}
      role="dialog"
      aria-modal="true"
      aria-label={active.headline}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        className={`cq-pop-box ${isSplit ? "cq-pop-box--split" : "cq-pop-box--spotlight"} ${motionClass}`}
        style={boxStyle}
      >
        <button type="button" className="cq-pop-close" aria-label="Close popup" onClick={dismiss}>
          <X size={16} />
        </button>

        {isSplit && (
          <div className="cq-pop-media">
            {active.imageKey ? (
              <img src={`${CDN}/${active.imageKey}`} alt={active.headline} />
            ) : (
              <div style={{ width: "44%" }}>
                <BrandLogo kind="mark" theme="color" />
              </div>
            )}
          </div>
        )}

        <div className="cq-pop-content">
          {active.badgeText && (
            <span className="cq-tag" style={{ justifySelf: isSplit ? "start" : "center" }}>
              {active.badgeText}
            </span>
          )}
          <h2 className="cq-h2" style={{ color: st.textColor, fontSize: "clamp(1.5rem, 2.8vw, 2.2rem)" }}>
            {active.headline}
          </h2>
          <div className="cq-pop-body" dangerouslySetInnerHTML={{ __html: active.bodyHtmlSanitized }} />
          <div className="cq-pop-actions" style={{ justifyContent: isSplit ? "flex-start" : "center" }}>
            <Link
              href={active.primaryCtaPath}
              className="cq-btn"
              style={{ borderColor: st.accentColor, background: st.accentColor, color: "#FFFDFB" }}
              onClick={dismiss}
            >
              {active.primaryCtaLabel}
            </Link>
            {active.secondaryCtaLabel && active.secondaryCtaPath && (
              <Link
                href={active.secondaryCtaPath}
                className="cq-btn cq-btn--soft"
                onClick={dismiss}
              >
                {active.secondaryCtaLabel}
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}