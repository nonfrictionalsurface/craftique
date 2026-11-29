"use client";

import React, { useEffect, useRef } from "react";

export function ScrollStitchProgress() {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = barRef.current;
      if (!el) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const pct = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      el.style.setProperty("--p", `${(pct * 100).toFixed(2)}%`);
      el.style.setProperty("--on", pct > 0.004 ? "1" : "0");
    };

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={barRef} className="cq-scroll-progress" aria-hidden="true">
      <i />
      <b />
    </div>
  );
}