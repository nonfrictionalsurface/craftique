"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { BloomLoader, StitchLoader } from "./BrandLoaders";

const WARM_TTL_MS = 3 * 60_000;
const REVEAL_DELAY_MS = 450;
const MANUAL_COOLDOWN_MS = 4_000;
const BACKOFF_SCHEDULE_MS = [4_000, 8_000, 14_000, 22_000, 30_000];

const WAKE_MESSAGES = [
  "Waking up the studio workbench\u2026",
  "Warming up the database\u2026",
  "Threading the needle\u2026",
  "Gathering handcrafted pieces\u2026",
  "Almost stitched together\u2026",
];

type GateState = "idle" | "waking" | "paused" | "awake";

export function BackendWakeupGate({
  children,
}: {
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [booted, setBooted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [state, setState] = useState<GateState>("idle");
  const [attempt, setAttempt] = useState(0);
  const [countdownSec, setCountdownSec] = useState(0);
  const [tabHidden, setTabHidden] = useState(false);
  const [manualCooldown, setManualCooldown] = useState(false);

  const runningRef = useRef(false);
  const isMountedRef = useRef(true);
  const visibleRef = useRef(false);
  const bootedRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef(0);

  const setOverlayVisible = useCallback((next: boolean) => {
    visibleRef.current = next;
    setVisible(next);
  }, []);

  const markBooted = useCallback(() => {
    bootedRef.current = true;
    setBooted(true);
  }, []);

  const clearTimers = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (revealTimerRef.current) {
      clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  const markWarm = useCallback(() => {
    try {
      window.sessionStorage.setItem("cq_api_warm_until", String(Date.now() + WARM_TTL_MS));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const isWarmCached = useCallback((): boolean => {
    try {
      const until = Number.parseInt(window.sessionStorage.getItem("cq_api_warm_until") ?? "0", 10);
      return Number.isFinite(until) && until > Date.now();
    } catch {
      return false;
    }
  }, []);

  const runProbe = useCallback(
    async (isManual = false) => {
      if (!isMountedRef.current) return;
      if (document.hidden && !isManual) {
        setTabHidden(true);
        return;
      }

      clearTimers();

      if (attemptRef.current === 0 && !visibleRef.current) {
        revealTimerRef.current = setTimeout(() => {
          if (isMountedRef.current && runningRef.current) {
            setOverlayVisible(true);
            setState("waking");
          }
        }, REVEAL_DELAY_MS);
      } else {
        setOverlayVisible(true);
        setState("waking");
      }

      let healthy = false;
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        healthy = res.ok;
      } catch {
        healthy = false;
      }

      if (!isMountedRef.current) return;
      if (revealTimerRef.current) {
        clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }

      if (healthy) {
        runningRef.current = false;
        attemptRef.current = 0;
        markWarm();

        if (visibleRef.current) {
          setState("awake");
          setCountdownSec(0);
          router.refresh();
          setTimeout(() => {
            if (!isMountedRef.current) return;
            setFadingOut(true);
            setTimeout(() => {
              if (!isMountedRef.current) return;
              setOverlayVisible(false);
              setFadingOut(false);
              setState("idle");
              // Mount storefront & start LogoReveal from frame 0 right as wakeup screen clears
              markBooted();
            }, 420);
          }, 520);
        } else {
          setState("idle");
          markBooted();
        }
        return;
      }

      setOverlayVisible(true);
      const nextRetryIdx = attemptRef.current;

      if (nextRetryIdx >= BACKOFF_SCHEDULE_MS.length) {
        runningRef.current = false;
        setState("paused");
        setCountdownSec(0);
        return;
      }

      const waitMs = BACKOFF_SCHEDULE_MS[nextRetryIdx]!;
      attemptRef.current = nextRetryIdx + 1;
      setAttempt(attemptRef.current);
      setState("waking");

      let remaining = Math.ceil(waitMs / 1000);
      setCountdownSec(remaining);

      countdownTimerRef.current = setInterval(() => {
        remaining = Math.max(0, remaining - 1);
        setCountdownSec(remaining);
      }, 1000);

      retryTimerRef.current = setTimeout(() => {
        if (countdownTimerRef.current) {
          clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        void runProbe(false);
      }, waitMs);
    },
    [clearTimers, markBooted, markWarm, router, setOverlayVisible]
  );

  const startWakeupCycle = useCallback(
    (force = false) => {
      if (runningRef.current && !force) return;
      runningRef.current = true;
      attemptRef.current = 0;
      setAttempt(0);
      setFadingOut(false);
      void runProbe(force);
    },
    [runProbe]
  );

  useEffect(() => {
    isMountedRef.current = true;

    const params = new URLSearchParams(window.location.search);
    if (params.get("wakeup") === "preview") {
      setOverlayVisible(true);
      setState("waking");
      setAttempt(2);
      setCountdownSec(12);
      return () => {
        isMountedRef.current = false;
      };
    }

    if (isWarmCached()) {
      markBooted();
    } else {
      startWakeupCycle(false);
    }

    const onSleeping = () => {
      startWakeupCycle(false);
    };

    const onVisibilityChange = () => {
      const hidden = document.hidden;
      setTabHidden(hidden);
      if (hidden) {
        clearTimers();
      } else if (runningRef.current && !bootedRef.current) {
        void runProbe(false);
      }
    };

    window.addEventListener("cq:backend-sleeping", onSleeping);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      isMountedRef.current = false;
      clearTimers();
      window.removeEventListener("cq:backend-sleeping", onSleeping);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [clearTimers, isWarmCached, markBooted, runProbe, setOverlayVisible, startWakeupCycle]);

  const handleManualCheck = () => {
    if (manualCooldown) return;
    setManualCooldown(true);
    setTimeout(() => {
      if (isMountedRef.current) setManualCooldown(false);
    }, MANUAL_COOLDOWN_MS);
    startWakeupCycle(true);
  };

  const isAwake = state === "awake";
  const isPaused = state === "paused";
  const progressPct = isAwake
    ? 100
    : isPaused
      ? 92
      : Math.min(88, 16 + attempt * 15);
  const message = isAwake
    ? "The studio is awake."
    : isPaused
      ? "The studio is still resting."
      : WAKE_MESSAGES[Math.min(WAKE_MESSAGES.length - 1, attempt)]!;

  return (
    <>
      {booted ? children : null}

      {!booted && !visible && (
        <div
          aria-busy="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9998,
            background: "var(--cq-bg, var(--cq-linen, #FAF5EF))",
          }}
        />
      )}

      {visible && (
        <div
          className={`cq-wakeup${fadingOut ? " is-gone" : ""}`}
          role="status"
          aria-live="polite"
          style={{ zIndex: 9999 }}
        >
          <div className="cq-wakeup-card cq-card cq-card--stitched">
            <BloomLoader size={108} done={isAwake} label="" />

            <p className="cq-eyebrow" style={{ marginBottom: 0 }}>
              {isAwake ? "Connected" : isPaused ? "Studio Standby" : "Waking Backend"}
            </p>

            <h2 className="cq-h3" style={{ fontStyle: "italic" }}>
              {message}
            </h2>

            <StitchLoader progress={progressPct} width={260} />

            {isPaused ? (
              <p className="cq-small" style={{ margin: 0, maxWidth: "38ch" }}>
                Our cloud server or database may be paused on a free-tier schedule. Automatic checks
                have stopped to protect capacity\u2014tap below to check again.
              </p>
            ) : !isAwake ? (
              <p className="cq-small" style={{ margin: 0, maxWidth: "38ch" }}>
                {tabHidden
                  ? "Paused while this tab is in the background."
                  : countdownSec > 0
                    ? `Our server wakes on demand (usually 20\u201345 seconds). Next check in ${countdownSec}s \u00B7 Check ${attempt} of ${BACKOFF_SCHEDULE_MS.length}.`
                    : "Checking connection to our studio workbench\u2026"}
              </p>
            ) : (
              <p className="cq-small" style={{ margin: 0 }}>
                Opening the studio\u2026
              </p>
            )}

            {!isAwake && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                <button
                  type="button"
                  className="cq-btn cq-btn--stitch cq-btn--sm"
                  disabled={manualCooldown}
                  onClick={handleManualCheck}
                >
                  <RefreshCw size={13} />
                  <span>
                    {manualCooldown
                      ? "Checking\u2026"
                      : isPaused
                        ? "Try Waking Studio Again"
                        : "Check Now"}
                  </span>
                </button>
                <button
                  type="button"
                  className="cq-btn cq-btn--soft cq-btn--sm"
                  onClick={() => {
                    clearTimers();
                    runningRef.current = false;
                    setOverlayVisible(false);
                    markBooted();
                  }}
                >
                  Browse Offline Preview
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
