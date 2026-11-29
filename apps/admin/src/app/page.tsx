"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { adminApi, formatInr } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

interface SummaryData {
  productCount: number;
  lowStockCount: number;
  orderCount: number;
  paidRevenue: number;
  openCommissions: number;
  activePopups: number;
}

export default function AdminDashboardPage() {
  const [summary, setSummary] = useState<SummaryData | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [prodRes, ordRes, comRes, popRes] = await Promise.all([
          adminApi<Array<{ variants: Array<{ inventoryCount: number; lowStockThreshold: number }> }>>("/admin/products"),
          adminApi<Array<{ status: string; totalAmount: string }>>("/admin/orders"),
          adminApi<Array<{ status: string }>>("/admin/custom-requests"),
          adminApi<Array<{ isActive: boolean }>>("/admin/popups"),
        ]);
        if (!mounted) return;

        let lowStockCount = 0;
        for (const p of prodRes.data) {
          for (const v of p.variants) {
            if (v.inventoryCount <= v.lowStockThreshold) lowStockCount += 1;
          }
        }
        const paidRevenue = ordRes.data
          .filter((o) => ["PAID", "SHIPPED", "DELIVERED"].includes(o.status))
          .reduce((sum, o) => sum + Number.parseFloat(o.totalAmount || "0"), 0);

        setSummary({
          productCount: prodRes.data.length,
          lowStockCount,
          orderCount: ordRes.data.length,
          paidRevenue,
          openCommissions: comRes.data.filter((c) => !["CLOSED", "REJECTED"].includes(c.status)).length,
          activePopups: popRes.data.filter((p) => p.isActive).length,
        });
      } catch {
        // AdminShell handles 401 redirect
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <AdminShell>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">Craftique Studio Overview</p>
          <h1 className="adm-h1">Workbench &amp; Operations</h1>
        </div>
        <Link href="/catalog" className="adm-btn adm-btn--primary adm-btn--sm">
          <span>Manage Catalog</span>
          <ArrowRight size={14} />
        </Link>
      </div>

      <div className="adm-grid-4" style={{ marginBottom: 24 }}>
        <div className="adm-card adm-stat">
          <span className="adm-label">Settled Revenue</span>
          <b>{summary ? formatInr(summary.paidRevenue) : "—"}</b>
          <span className="adm-muted">{summary?.orderCount ?? 0} total orders</span>
        </div>

        <div className="adm-card adm-stat">
          <span className="adm-label">Catalog Editions</span>
          <b>{summary?.productCount ?? "—"}</b>
          <span className="adm-muted">{summary?.lowStockCount ?? 0} low-stock variants</span>
        </div>

        <div className="adm-card adm-stat">
          <span className="adm-label">Open Commissions</span>
          <b>{summary?.openCommissions ?? "—"}</b>
          <span className="adm-muted">Custom requests &amp; active quotes</span>
        </div>

        <div className="adm-card adm-stat">
          <span className="adm-label">Active Popups</span>
          <b>{summary?.activePopups ?? "—"}</b>
          <span className="adm-muted">Live storefront campaigns</span>
        </div>
      </div>

      <div className="adm-grid-2">
        <div className="adm-card adm-card--stitched" style={{ display: "grid", gap: 12 }}>
          <h2 className="adm-h2">Quick Studio Actions</h2>
          <p className="adm-muted" style={{ margin: 0 }}>
            Every Admin mutation is protected by ETag optimistic locking, immutable AuditLog entries,
            and signed storefront cache revalidation.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <Link href="/orders" className="adm-btn adm-btn--sm">Orders &amp; Refunds</Link>
            <Link href="/commissions" className="adm-btn adm-btn--sm">Quote Builder</Link>
            <Link href="/design" className="adm-btn adm-btn--sm">Design Studio</Link>
            <Link href="/popups" className="adm-btn adm-btn--sm">Popup Composer</Link>
          </div>
        </div>

        <div className="adm-card" style={{ display: "grid", gap: 10 }}>
          <h2 className="adm-h2">Security Posture</h2>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, display: "grid", gap: 6 }}>
            <li>2FA TOTP active with 15-minute sliding Redis session.</li>
            <li>Same-origin admin proxy enforcing Origin + X-Requested-With.</li>
            <li>Least-privilege PostgreSQL role protecting append-only AuditLog &amp; refund invariants.</li>
          </ul>
        </div>
      </div>
    </AdminShell>
  );
}