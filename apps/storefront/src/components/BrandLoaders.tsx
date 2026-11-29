"use client";

import React, { useEffect, useState } from "react";

const PATHS = {
  p1: "M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z",
  p2: "M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z",
  p3: "M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z",
  p4: "M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z",
  thread:
    "M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160",
  tail: "M91 169 C76 179 68 190 67 202",
} as const;

export function BloomLoader({
  size = 88,
  dark = false,
  done = false,
  label = "Threading the needle…",
}: {
  size?: number;
  dark?: boolean;
  done?: boolean;
  label?: string;
}) {
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 12 }}>
      <div
        className={`cq-ld cq-ld-bloom${done ? " is-done" : ""}`}
        data-theme={dark ? "dark" : undefined}
        role="status"
        style={{ "--ld-size": `${size}px` } as React.CSSProperties}
      >
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="ring" cx="60" cy="60" r="55" />
          <g transform="translate(60 60) scale(.58) translate(-112 -112)">
            <path className="petal" style={{ "--i": 0 } as React.CSSProperties} d={PATHS.p1} />
            <path className="petal" style={{ "--i": 1 } as React.CSSProperties} d={PATHS.p2} />
            <path className="petal" style={{ "--i": 2 } as React.CSSProperties} d={PATHS.p3} />
            <path className="petal" style={{ "--i": 3 } as React.CSSProperties} d={PATHS.p4} />
            <circle className="bead" cx="112" cy="112" r="8.5" />
          </g>
        </svg>
        <span className="cq-sr">{label || "Loading…"}</span>
      </div>
      {label && (
        <span style={{ fontStyle: "italic", fontFamily: "var(--cq-serif)", color: "var(--cq-muted)" }}>
          {label}
        </span>
      )}
    </div>
  );
}

export function ThreadLoader({
  size = 96,
  dark = false,
  label = "Gathering threads…",
}: {
  size?: number;
  dark?: boolean;
  label?: string;
}) {
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 10 }}>
      <div
        className="cq-ld cq-ld-thread"
        data-theme={dark ? "dark" : undefined}
        role="status"
        style={{ "--ld-size": `${size}px` } as React.CSSProperties}
      >
        <svg viewBox="58 112 100 100" aria-hidden="true">
          <path className="ghost" d={PATHS.thread} />
          <path className="ghost" d={PATHS.tail} />
          <path className="line" pathLength={1} d={PATHS.thread} />
          <path className="line tail" pathLength={1} d={PATHS.tail} />
          <g className="needle">
            <circle r="7" className="glow" />
            <circle r="3.6" className="bead" />
          </g>
        </svg>
        <span className="cq-sr">{label}</span>
      </div>
      {label && (
        <span style={{ fontStyle: "italic", fontFamily: "var(--cq-serif)", color: "var(--cq-muted)" }}>
          {label}
        </span>
      )}
    </div>
  );
}

export function StitchLoader({
  progress,
  dark = false,
  width = 260,
}: {
  progress?: number;
  dark?: boolean;
  width?: number;
}) {
  const isDet = typeof progress === "number";
  const clamped = isDet ? Math.max(0, Math.min(100, Math.round(progress))) : 0;

  return (
    <div
      className={`cq-ld cq-ld-stitch${isDet ? " is-det" : ""}`}
      data-theme={dark ? "dark" : undefined}
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={isDet ? 0 : undefined}
      aria-valuemax={isDet ? 100 : undefined}
      aria-valuenow={isDet ? clamped : undefined}
      style={{ "--p": clamped, width: `min(${width}px, 100%)` } as React.CSSProperties}
    >
      <div className="track" />
      <div className="fill" />
      <span className="bead b1" />
      <span className="bead b2" />
    </div>
  );
}

export function MiniSpinner({ dark = false }: { dark?: boolean }) {
  return (
    <span className="cq-ld cq-ld-mini" data-theme={dark ? "dark" : undefined} role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle className="track" cx="12" cy="12" r="9.5" />
        <g className="orbit">
          <path className="arc" d="M12 2.5 A9.5 9.5 0 0 1 21.5 12" />
          <circle className="bead" cx="21.5" cy="12" r="2.1" />
        </g>
      </svg>
      <span className="cq-sr">Loading…</span>
    </span>
  );
}

const SPLASH_MSGS = [
  "Threading the needle…",
  "Gathering petals…",
  "Stitching it together…",
  "Tying the last knot…",
];

/**
 * First-session Craftique intro splash: runs Bloom + Stitch progress once per session,
 * then hands smoothly over to the animated Logo Reveal on the hero.
 */
export function PageSplashLoader({
  onFinished,
}: {
  onFinished?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const [gone, setGone] = useState(false);
  const [done, setDone] = useState(false);
  const [pct, setPct] = useState(0);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem("cq_splash_seen")) {
        onFinished?.();
        return;
      }
      window.sessionStorage.setItem("cq_splash_seen", "1");
    } catch {
      onFinished?.();
      return;
    }

    setVisible(true);
    const duration = 1800;
    const t0 = performance.now();
    let raf = 0;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let removeTimer: ReturnType<typeof setTimeout> | undefined;

    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const val =
        t < 0.55
          ? (1 - Math.pow(1 - t / 0.55, 2.2)) * 72
          : 72 + ease((t - 0.55) / 0.45) * 28;
      setPct(Math.round(val));
      if (t < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        setPct(100);
        setDone(true);
        holdTimer = setTimeout(() => {
          setGone(true);
          onFinished?.();
          removeTimer = setTimeout(() => setVisible(false), 700);
        }, 550);
      }
    };

    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      if (holdTimer) clearTimeout(holdTimer);
      if (removeTimer) clearTimeout(removeTimer);
    };
  }, [onFinished]);

  if (!visible) return null;

  const msgIdx = Math.min(
    SPLASH_MSGS.length - 1,
    Math.floor(pct / (100 / SPLASH_MSGS.length))
  );

  return (
    <div className={`cq-splash${gone ? " is-gone" : ""}`} role="status" aria-live="polite">
      <div className="cq-splash-in">
        <BloomLoader size={124} done={done} label="" />
        <p className="cq-splash-msg">{done ? "Welcome." : SPLASH_MSGS[msgIdx]}</p>
        <StitchLoader progress={pct} width={260} />
        <p className="cq-splash-pct" aria-hidden="true">
          {pct}%
        </p>
      </div>
    </div>
  );
}