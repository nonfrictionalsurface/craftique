"use client";

import React, { useEffect, useState } from "react";
import { Eye, LogOut } from "lucide-react";
import { clientApi } from "@/lib/api";
import type { CustomerProfile } from "@/lib/types";

export function ImpersonationBanner() {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await clientApi<CustomerProfile>("/auth/me");
        if (active && res.data.readOnly) {
          setProfile(res.data);
        }
      } catch {
        // Not signed in or not impersonating
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!profile?.readOnly) return null;

  const handleExit = async () => {
    await clientApi("/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/";
  };

  return (
    <div className="cq-imp-banner" role="status">
      <Eye size={15} />
      <span>
        <strong>Read-Only Support View:</strong> Inspecting account {profile.email}. All mutations
        and checkout actions are disabled.
      </span>
      <button
        type="button"
        className="cq-btn cq-btn--sm"
        style={{ borderColor: "#D9B8B5", color: "#FBEFEA", padding: "7px 14px" }}
        onClick={() => void handleExit()}
      >
        <LogOut size={13} />
        <span>End Support View</span>
      </button>
    </div>
  );
}