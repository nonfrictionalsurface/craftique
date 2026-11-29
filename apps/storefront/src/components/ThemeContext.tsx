"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type BrandColorMode = "light" | "dark";

interface ThemeContextValue {
  mode: BrandColorMode;
  toggleMode: () => void;
  setMode: (next: BrandColorMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "craftique_color_mode";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<BrandColorMode>("light");

  const applyMode = useCallback((next: BrandColorMode) => {
    setModeState(next);
    if (typeof document !== "undefined") {
      if (next === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.removeAttribute("data-theme");
      }
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "dark" || saved === "light") {
        applyMode(saved);
      }
    } catch {
      // Default to Linen light
    }
  }, [applyMode]);

  const toggleMode = useCallback(() => {
    applyMode(mode === "dark" ? "light" : "dark");
  }, [applyMode, mode]);

  return (
    <ThemeContext.Provider value={{ mode, toggleMode, setMode: applyMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useBrandTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useBrandTheme must be used inside ThemeProvider");
  return ctx;
}