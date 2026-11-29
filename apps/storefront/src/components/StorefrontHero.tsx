"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RotateCw } from "lucide-react";
import { LogoReveal } from "./LogoReveal";

const PETALS = [
  { x: "4%", sz: "18px", dur: "21s", dl: "-3s", sw: "6s", r0: "-28deg", r1: "260deg", o: ".56" },
  { x: "11%", sz: "14px", dur: "28s", dl: "-14s", sw: "5.2s", r0: "14deg", r1: "320deg", o: ".45" },
  { x: "18%", sz: "24px", dur: "23s", dl: "-7s", sw: "7.4s", r0: "-18deg", r1: "290deg", o: ".62" },
  { x: "25%", sz: "15px", dur: "30s", dl: "-20s", sw: "4.8s", r0: "26deg", r1: "370deg", o: ".42" },
  { x: "32%", sz: "20px", dur: "19s", dl: "-11s", sw: "6.6s", r0: "-34deg", r1: "240deg", o: ".58" },
  { x: "39%", sz: "13px", dur: "26s", dl: "-2s", sw: "5.8s", r0: "10deg", r1: "340deg", o: ".40" },
  { x: "46%", sz: "22px", dur: "24s", dl: "-16s", sw: "7.1s", r0: "-22deg", r1: "310deg", o: ".52" },
  { x: "53%", sz: "16px", dur: "29s", dl: "-9s", sw: "4.6s", r0: "32deg", r1: "390deg", o: ".46" },
  { x: "60%", sz: "26px", dur: "20s", dl: "-24s", sw: "6.2s", r0: "-16deg", r1: "250deg", o: ".60" },
  { x: "67%", sz: "14px", dur: "27s", dl: "-6s", sw: "5.4s", r0: "20deg", r1: "360deg", o: ".44" },
  { x: "73%", sz: "21px", dur: "22s", dl: "-18s", sw: "6.8s", r0: "-30deg", r1: "280deg", o: ".54" },
  { x: "79%", sz: "15px", dur: "31s", dl: "-12s", sw: "5.0s", r0: "8deg", r1: "400deg", o: ".40" },
  { x: "84%", sz: "25px", dur: "18s", dl: "-5s", sw: "7.5s", r0: "-24deg", r1: "220deg", o: ".64" },
  { x: "89%", sz: "17px", dur: "25s", dl: "-22s", sw: "5.6s", r0: "28deg", r1: "350deg", o: ".48" },
  { x: "93%", sz: "19px", dur: "23s", dl: "-1s", sw: "6.4s", r0: "-12deg", r1: "300deg", o: ".52" },
  { x: "96%", sz: "14px", dur: "27s", dl: "-15s", sw: "4.9s", r0: "18deg", r1: "330deg", o: ".42" },
];

const SPARKLES = [
  { x: "9%", y: "18%", sz: "14px", dl: "-0.8s" },
  { x: "22%", y: "72%", sz: "12px", dl: "-2.1s" },
  { x: "35%", y: "14%", sz: "16px", dl: "-1.5s" },
  { x: "52%", y: "82%", sz: "11px", dl: "-3.2s" },
  { x: "68%", y: "16%", sz: "15px", dl: "-0.4s" },
  { x: "81%", y: "26%", sz: "13px", dl: "-2.6s" },
  { x: "90%", y: "66%", sz: "17px", dl: "-1.1s" },
  { x: "14%", y: "48%", sz: "11px", dl: "-3.6s" },
  { x: "76%", y: "78%", sz: "14px", dl: "-1.9s" },
];

export function StorefrontHero(_props: { productCount?: number }) {
  const heroRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [playKey, setPlayKey] = useState(0);
  const [done, setDone] = useState(false);

  const handleDone = useCallback(() => {
    setDone(true);
    window.dispatchEvent(new CustomEvent("cq:hero-done"));
  }, []);

  const handleReplay = useCallback(() => {
    setDone(false);
    setPlayKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key === "r" || e.key === "R") &&
        !/input|textarea|select/i.test((e.target as HTMLElement | null)?.tagName ?? "") &&
        window.scrollY < 200
      ) {
        handleReplay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleReplay]);

  useEffect(() => {
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !window.matchMedia("(pointer: fine)").matches
    ) {
      return;
    }
    const hero = heroRef.current;
    const stage = stageRef.current;
    if (!hero || !stage) return;

    let raf = 0;
    let mx = 0;
    let my = 0;

    const onMove = (e: PointerEvent) => {
      const r = hero.getBoundingClientRect();
      mx = ((e.clientX - r.left) / r.width) * 2 - 1;
      my = ((e.clientY - r.top) / r.height) * 2 - 1;
      if (!raf) {
        raf = window.requestAnimationFrame(() => {
          raf = 0;
          stage.style.setProperty("--mx", mx.toFixed(3));
          stage.style.setProperty("--my", my.toFixed(3));
        });
      }
    };

    const onLeave = () => {
      stage.style.setProperty("--mx", "0");
      stage.style.setProperty("--my", "0");
    };

    hero.addEventListener("pointermove", onMove);
    hero.addEventListener("pointerleave", onLeave);
    return () => {
      hero.removeEventListener("pointermove", onMove);
      hero.removeEventListener("pointerleave", onLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <section
      ref={heroRef}
      id="top"
      className={`cq-brand-hero${done ? " is-done" : ""}`}
      aria-label="Craftique logo reveal"
    >
      <div className="cq-brand-hero-bg" aria-hidden="true" />

      <div className={`cq-hero-fx${done ? " on" : ""}`} aria-hidden="true">
        {PETALS.map((p, idx) => (
          <div
            key={idx}
            className="cq-fx-fall"
            style={
              {
                "--x": p.x,
                "--sz": p.sz,
                "--dur": p.dur,
                "--dl": p.dl,
                "--sw": p.sw,
                "--r0": p.r0,
                "--r1": p.r1,
                "--o": p.o,
              } as React.CSSProperties
            }
          >
            <span>
              <svg viewBox="70 36 66 78">
                <path d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z" />
              </svg>
            </span>
          </div>
        ))}
        {SPARKLES.map((s, idx) => (
          <svg
            key={idx}
            className="cq-fx-twinkle"
            viewBox="0 0 24 24"
            style={
              {
                "--x": s.x,
                "--y": s.y,
                "--sz": s.sz,
                "--dl": s.dl,
              } as React.CSSProperties
            }
          >
            <path d="M12 2V22M2 12H22" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </svg>
        ))}
      </div>

      <div ref={stageRef} className="cq-brand-hero-stage">
        <LogoReveal playKey={playKey} speed={1} onDone={handleDone} />
      </div>

      <div className="cq-brand-hero-meta">
        <p className="cq-brand-hero-s">
          The things we keep are the things someone cared enough to make.
        </p>
        <div className="cq-brand-hero-ctas">
          <Link href="/products" className="cq-btn cq-btn--stitch cq-btn--sm">
            Explore Collection
          </Link>
          <Link href="/custom" className="cq-btn cq-btn--soft cq-btn--sm">
            Commission a Piece
          </Link>
        </div>
        <a className="cq-scroll-cue" href="#collection">
          <span>Scroll</span>
          <i />
        </a>
      </div>

      <button
        type="button"
        className="cq-btn cq-btn--soft cq-btn--sm cq-brand-hero-replay"
        onClick={handleReplay}
      >
        <RotateCw size={12} />
        <span>Replay intro</span>
      </button>
    </section>
  );
}