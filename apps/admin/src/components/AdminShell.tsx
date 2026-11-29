"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FileText,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Package,
  Palette,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { adminApi, AdminApiError } from "@/lib/admin-api";

export interface AdminUser {
  id: string;
  email: string;
  totpEnabled: boolean;
  createdAt: string;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/catalog", label: "Catalog & Stock", icon: Package },
  { href: "/orders", label: "Orders & Refunds", icon: ShoppingBag },
  { href: "/commissions", label: "Commissions", icon: Sparkles },
  { href: "/design", label: "Design Studio", icon: Palette },
  { href: "/popups", label: "Popup Engine", icon: Megaphone },
  { href: "/content", label: "Portfolio & CMS", icon: FileText },
];

export function AdminShell({
  children,
  cacheWarning,
  onClearWarning,
}: {
  children: React.ReactNode;
  cacheWarning?: string | null;
  onClearWarning?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await adminApi<AdminUser>("/admin/me");
        if (active) setAdmin(res.data);
      } catch (err) {
        if (err instanceof AdminApiError && (err.status === 401 || err.status === 403)) {
          router.replace("/login");
          return;
        }
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const handleLogout = async () => {
    await adminApi("/admin/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  };

  if (checking) {
    return (
      <div className="adm-login-page">
        <p style={{ fontFamily: "var(--cq-serif)", fontStyle: "italic", fontSize: "1.15rem" }}>
          Verifying studio session…
        </p>
      </div>
    );
  }

  if (!admin) return null;

  return (
    <div className="adm-shell">
      <aside className="adm-sidebar">
        <div className="adm-brand">
          <svg viewBox="0 0 240 240" width="38" height="38" aria-hidden="true">
            <g transform="translate(8 8)" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="112" cy="112" r="102" stroke="#8B6B71" strokeWidth="3" strokeDasharray="2 9" />
              <path d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z" fill="#6A4C51" stroke="#E6B1B9" strokeWidth="4" />
              <path d="M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z" fill="#6A4C51" stroke="#E6B1B9" strokeWidth="4" />
              <path d="M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z" fill="#6A4C51" stroke="#E6B1B9" strokeWidth="4" />
              <path d="M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z" fill="#6A4C51" stroke="#E6B1B9" strokeWidth="4" />
              <circle cx="112" cy="112" r="10" fill="#D9B27A" />
            </g>
          </svg>
          <div>
            <b>Craftique</b>
            <span>Studio Control</span>
          </div>
        </div>

        <nav className="adm-nav" aria-label="Admin sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
                <Icon size={16} strokeWidth={1.7} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="adm-sidebar-foot">
          <div style={{ fontSize: 12.5, color: "#D9B8B5", wordBreak: "break-all" }}>
            {admin.email}
          </div>
          <button
            type="button"
            className="adm-btn adm-btn--sm"
            style={{ borderColor: "#8B6B71", color: "#FBEFEA", width: "100%" }}
            onClick={() => void handleLogout()}
          >
            <LogOut size={13} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <main className="adm-main">
        {cacheWarning && (
          <div className="adm-alert adm-alert--warn" style={{ marginBottom: 20, justifyContent: "space-between" }}>
            <span>
              <strong>207 Partial Cache Sync:</strong> {cacheWarning}
            </span>
            {onClearWarning && (
              <button type="button" className="adm-btn adm-btn--sm" onClick={onClearWarning}>
                Dismiss
              </button>
            )}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}