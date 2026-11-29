"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useBrandTheme } from "./ThemeContext";

const PATHS = {
  p1: "M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z",
  p2: "M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z",
  p3: "M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z",
  p4: "M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z",
  thread:
    "M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160",
  tail: "M91 169 C76 179 68 190 67 202",
  leaf: "M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z",
  vein: "M56 164 C64 163 70 161 77 158",
  spark1: "M177 49 L177 63 M170 56 L184 56",
  spark2: "M44 82 L44 91 M39.5 86.5 L48.5 86.5",
} as const;

const WORD = "Craftique".split("");
const TAG_WORDS = ["HANDMADE", "WITH", "HEART"] as const;

const DEFAULT_WX = [300, 353, 384, 424, 452, 480, 504, 546, 591];
const DEFAULT_TX = [408, 558, 636];
const TOTAL_MS = 5400;

export function LogoReveal({
  speed = 1,
  playKey = 0,
  forceStacked = false,
  onDone,
}: {
  speed?: number;
  playKey?: number;
  forceStacked?: boolean;
  onDone?: () => void;
}) {
  const uid = useId().replace(/:/g, "");
  const { mode } = useBrandTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(forceStacked);
  const [wx, setWx] = useState<number[]>(DEFAULT_WX);
  const [tx, setTx] = useState<number[]>(DEFAULT_TX);
  const [stackedDx, setStackedDx] = useState(-160);
  const [animClass, setAnimClass] = useState<"" | "play" | "fade">("");

  useEffect(() => {
    const ns = "http://www.w3.org/2000/svg";
    const probe = document.createElementNS(ns, "svg");
    probe.setAttribute("width", "1000");
    probe.setAttribute("height", "300");
    probe.setAttribute("viewBox", "0 0 1000 300");
    probe.style.cssText =
      "position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none";
    probe.innerHTML =
      '<text id="w" x="300" y="148" font-size="76" letter-spacing="1.4" style="font-family:Georgia,\'Times New Roman\',serif">Craftique</text>' +
      '<text id="t" x="560" y="216" font-size="17" letter-spacing="4.2" text-anchor="middle" style="font-family:\'Trebuchet MS\',Arial,sans-serif;font-weight:500">HANDMADE WITH HEART</text>';
    document.body.appendChild(probe);

    try {
      const wEl = probe.querySelector("#w") as SVGTextElement | null;
      const tEl = probe.querySelector("#t") as SVGTextElement | null;
      if (wEl && tEl) {
        const nextWx: number[] = [];
        for (let i = 0; i < WORD.length; i++) {
          nextWx.push(wEl.getStartPositionOfChar(i).x);
        }
        const wEnd = wEl.getEndPositionOfChar(WORD.length - 1).x;
        const wWidth = wEnd - nextWx[0]!;
        setStackedDx(280 - (nextWx[0]! + wWidth / 2));
        setWx(nextWx);
        setTx([0, 9, 14].map((idx) => tEl.getStartPositionOfChar(idx).x));
      }
    } catch {
      // Fallback defaults remain in place
    } finally {
      document.body.removeChild(probe);
    }
  }, []);

  useEffect(() => {
    if (forceStacked) {
      setNarrow(true);
      return;
    }
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setNarrow(el.clientWidth > 0 && el.clientWidth < 680);
    });
    ro.observe(el);
    setNarrow(el.clientWidth > 0 && el.clientWidth < 680);
    return () => ro.disconnect();
  }, [forceStacked]);

  const triggerPlay = useCallback(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setAnimClass("");
    const startTimer = window.setTimeout(() => {
      setAnimClass(reduced ? "fade" : "play");
    }, 60);
    const dur = (reduced ? 900 : TOTAL_MS / speed) + 60;
    const doneTimer = window.setTimeout(() => {
      onDone?.();
    }, dur);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone, speed]);

  useEffect(() => {
    return triggerPlay();
  }, [playKey, triggerPlay]);

  const maskId = `cqr-m-${uid}`;
  const gradId = `cqr-g-${uid}`;

  return (
    <div
      ref={hostRef}
      className={`cqr ${animClass}`}
      data-theme={mode}
      style={{ "--s": String(1 / speed) } as React.CSSProperties}
    >
      <svg
        className="cqr-svg"
        xmlns="http://www.w3.org/2000/svg"
        viewBox={narrow ? "0 0 560 400" : "-53 0 1000 300"}
        role="img"
        aria-label="Craftique — handmade with heart"
      >
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="-40" y="-40" width="304" height="304">
            <path
              className="cqr-mring"
              d="M112 13 A99 99 0 0 1 112 211 A99 99 0 0 1 112 13"
              fill="none"
              stroke="#fff"
              strokeWidth="14"
              strokeLinecap="butt"
              pathLength={1}
            />
          </mask>
          <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
            <stop offset="0" style={{ stopColor: "var(--c-glow)", stopOpacity: "var(--c-glow-a)" }} />
            <stop offset="1" style={{ stopColor: "var(--c-glow)", stopOpacity: 0 }} />
          </radialGradient>
        </defs>

        <g className="cqr-emblem" transform={narrow ? "translate(168 6)" : "translate(48 35)"}>
          <circle className="cqr-glow" cx="112" cy="112" r="150" fill={`url(#${gradId})`} />
          <g className="cqr-ringwrap">
            <g mask={`url(#${maskId})`}>
              <g className="cqr-spin">
                <circle
                  className="cqr-dots"
                  cx="112"
                  cy="112"
                  r="99"
                  strokeWidth="2.2"
                  strokeDasharray="1 8"
                  strokeLinecap="round"
                />
                <circle
                  className="cqr-dots cqr-dots-hot"
                  cx="112"
                  cy="112"
                  r="99"
                  strokeWidth="2.2"
                  strokeDasharray="1 8"
                  strokeLinecap="round"
                />
              </g>
            </g>
            <path
              className="cqr-thin"
              d="M112 24 A88 88 0 0 1 112 200 A88 88 0 0 1 112 24"
              pathLength={1}
            />
          </g>

          <g className="cqr-needlefade">
            <g className="cqr-needle">
              <circle className="cqr-needleglow" cx="112" cy="13" r="9" />
              <circle className="cqr-needlebead" cx="112" cy="13" r="3.4" />
            </g>
          </g>

          <circle className="cqr-lock" cx="112" cy="112" r="99" />

          <g className="cqr-petals">
            <g className="cqr-breathe">
              <path className="cqr-petal" style={{ "--d": 1550 } as React.CSSProperties} pathLength={1} d={PATHS.p1} />
              <path className="cqr-petal" style={{ "--d": 1730 } as React.CSSProperties} pathLength={1} d={PATHS.p2} />
              <path className="cqr-petal" style={{ "--d": 1910 } as React.CSSProperties} pathLength={1} d={PATHS.p3} />
              <path className="cqr-petal" style={{ "--d": 2090 } as React.CSSProperties} pathLength={1} d={PATHS.p4} />
            </g>
          </g>

          <circle className="cqr-ripple" cx="112" cy="112" r="8.5" />
          <circle className="cqr-center" cx="112" cy="112" r="8.5" />
          <path className="cqr-thread" pathLength={1} d={PATHS.thread} />
          <path className="cqr-tail" pathLength={1} d={PATHS.tail} />

          <g className="cqr-leafwrap">
            <path className="cqr-leaf" d={PATHS.leaf} />
            <path className="cqr-vein" pathLength={1} d={PATHS.vein} />
          </g>

          <g className="cqr-spark" style={{ "--d": 3350 } as React.CSSProperties}>
            <g className="cqr-spark-i">
              <path strokeWidth="2.4" d={PATHS.spark1} />
            </g>
          </g>
          <g className="cqr-spark" style={{ "--d": 3560 } as React.CSSProperties}>
            <g className="cqr-spark-i">
              <path strokeWidth="2" d={PATHS.spark2} />
            </g>
          </g>
        </g>

        <g className="cqr-wordg" transform={narrow ? `translate(${stackedDx} 158)` : undefined}>
          <g className="cqr-word">
            {WORD.map((ch, i) => (
              <text
                key={`${ch}-${i}`}
                className="cqr-l"
                x={wx[i]}
                y={148}
                style={{ "--i": i } as React.CSSProperties}
              >
                {ch}
              </text>
            ))}
          </g>
        </g>

        <g className="cqr-ruleg">
          <path className="cqr-rule" pathLength={1} d={narrow ? "M130 336 H430" : "M304 178 H820"} />
          <circle className="cqr-dot cqr-dot1" cx={narrow ? 118 : 292} cy={narrow ? 336 : 178} r="2.5" />
          <circle className="cqr-dot cqr-dot2" cx={narrow ? 442 : 832} cy={narrow ? 336 : 178} r="2.5" />
        </g>

        <g className="cqr-tagg" transform={narrow ? "translate(-280 156)" : undefined}>
          <g className="cqr-tag">
            {TAG_WORDS.map((word, i) => (
              <text
                key={word}
                className="cqr-tw"
                x={tx[i]}
                y={216}
                style={{ "--i": i } as React.CSSProperties}
              >
                {word}
              </text>
            ))}
          </g>
        </g>
      </svg>
    </div>
  );
}