"use client";

import dynamic from "next/dynamic";
import React from "react";
import { ImpersonationBanner } from "./ImpersonationBanner";

const LazyPopupEngine = dynamic(
  () => import("./PopupEngine").then((mod) => mod.PopupEngine),
  { ssr: false }
);

export function ClientExperienceShell() {
  return (
    <>
      <ImpersonationBanner />
      <LazyPopupEngine />
    </>
  );
}
