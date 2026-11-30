"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Moon, ShoppingBag, Sun, User, X } from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { useCart } from "./CartContext";
import { useBrandTheme } from "./ThemeContext";

const NAV_LINKS = [
  { href: "/products", label: "Collection" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/custom", label: "Commissions" },
  { href: "/track", label: "Track Order" },
  { href: "/our-story", label: "Our Story" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const { cart } = useCart();
  const { mode, toggleMode } = useBrandTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [homeNavShown, setHomeNavShown] = useState(!isHome);

  useEffect(() => {
    if (!isHome) {
      setHomeNavShown(true);
      return;
    }

    setHomeNavShown(window.scrollY > 80);

    const onHeroDone = () => setHomeNavShown(true);
    const onScroll = () => {
      if (window.scrollY > 80) setHomeNavShown(true);
    };
    const safetyTimer = window.setTimeout(() => setHomeNavShown(true), 6200);

    window.addEventListener("cq:hero-done", onHeroDone);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(safetyTimer);
      window.removeEventListener("cq:hero-done", onHeroDone);
      window.removeEventListener("scroll", onScroll);
    };
  }, [isHome]);

  const headerClass = isHome
    ? `cq-header cq-header--home${homeNavShown ? " is-shown" : ""}`
    : "cq-header";

  return (
    <header className={headerClass}>
      <div className="cq-wrap cq-header-in">
        <Link href="/" className="cq-nav-brand" aria-label="Craftique — Home">
          <span className="cq-nav-brand-mark">
            <BrandLogo kind="mark" theme={mode === "dark" ? "reversed" : "color"} />
          </span>
          <b>Craftique</b>
        </Link>

        <nav className="cq-nav" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              aria-current={pathname === item.href ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="cq-header-actions">
          <button
            type="button"
            className="cq-icon-btn"
            aria-label={mode === "dark" ? "Switch to Linen light theme" : "Switch to Mulberry Deep dark theme"}
            title={mode === "dark" ? "Linen light theme" : "Mulberry Deep theme"}
            onClick={toggleMode}
          >
            {mode === "dark" ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
          </button>

          <Link href="/account" className="cq-icon-btn" aria-label="Account">
            <User size={16} strokeWidth={1.7} />
            <span className="cq-sr">Account</span>
          </Link>

          <Link href="/checkout" className="cq-icon-btn" aria-label="Basket">
            <ShoppingBag size={16} strokeWidth={1.7} />
            <span>Basket</span>
            <span className="cq-badge-count">{cart.itemCount}</span>
          </Link>

          <button
            type="button"
            className="cq-icon-btn cq-mobile-toggle"
            aria-expanded={menuOpen}
            aria-label="Toggle menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav className="cq-mobile-menu" aria-label="Mobile navigation">
          {NAV_LINKS.map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}