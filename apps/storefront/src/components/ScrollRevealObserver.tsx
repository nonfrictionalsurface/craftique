"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function ScrollRevealObserver() {
  const pathname = usePathname();

  useEffect(() => {
    const reduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof IntersectionObserver === "undefined";

    const revealEl = (el: HTMLElement) => {
      if (el.dataset.cqIn !== "1") {
        el.dataset.cqIn = "1";
      }
    };

    const isVisibleOrAbove = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      return rect.height > 0 && rect.top <= window.innerHeight + 60;
    };

    const observed = new WeakSet<HTMLElement>();

    const io = reduced
      ? null
      : new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight) {
                revealEl(entry.target as HTMLElement);
                io?.unobserve(entry.target);
              }
            }
          },
          { rootMargin: "0px 0px 40px 0px", threshold: 0.01 }
        );

    const scan = () => {
      const nodes = document.querySelectorAll<HTMLElement>(".cq-rv");
      nodes.forEach((el) => {
        if (reduced || isVisibleOrAbove(el)) {
          revealEl(el);
          return;
        }
        if (io && !observed.has(el)) {
          observed.add(el);
          io.observe(el);
        }
      });
    };

    // Reveal anything already in view before enabling the pre-reveal hidden state
    const raf = window.requestAnimationFrame(() => {
      scan();
      if (!reduced) {
        document.documentElement.dataset.cqRv = "ready";
      }
    });

    // Catch Server Components that stream in after loading.tsx resolves
    const mo = new MutationObserver(() => {
      scan();
    });
    const root = document.querySelector("main") ?? document.body;
    mo.observe(root, { childList: true, subtree: true });

    // Scroll fallback for hash jumps (#collection) and fast wheel scrolling
    let scrollRaf = 0;
    const onScroll = () => {
      if (!scrollRaf) {
        scrollRaf = window.requestAnimationFrame(() => {
          scrollRaf = 0;
          scan();
        });
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    // Safety sweep after route transitions settle
    const settleTimer = window.setTimeout(scan, 350);

    return () => {
      window.cancelAnimationFrame(raf);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      window.clearTimeout(settleTimer);
      window.removeEventListener("scroll", onScroll);
      mo.disconnect();
      io?.disconnect();
    };
  }, [pathname]);

  return null;
}