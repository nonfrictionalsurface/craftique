"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { DemoNotice } from "./DemoNotice";

const AUTH_PREFIXES = ["/login", "/signup", "/register", "/auth"];
const PAYMENT_PREFIXES = ["/checkout", "/cart", "/custom"];

export function DemoRouteNotice() {
  const pathname = usePathname() || "";

  if (AUTH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return (
      <div style={{ padding: "0 20px" }}>
        <DemoNotice variant="signup" className="cq-demo-notice--banner" />
      </div>
    );
  }

  if (PAYMENT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return (
      <div style={{ padding: "0 20px" }}>
        <DemoNotice variant="payment" className="cq-demo-notice--banner" />
      </div>
    );
  }

  return null;
}