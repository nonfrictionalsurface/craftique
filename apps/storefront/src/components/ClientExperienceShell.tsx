"use client";

import dynamic from "next/dynamic";
import React from "react";
import { ImpersonationBanner } from "./ImpersonationBanner";
import { BackendWakeupGate } from "./BackendWakeupGate";

const LazyPopupEngine = dynamic(
  () => import("./PopupEngine").then((mod) => mod.PopupEngine),
  { ssr: false }
);

export function ClientExperienceShell() {
  return (
    <>
      <BackendWakeupGate />
      <ImpersonationBanner />
      <LazyPopupEngine />
    </>
  );
}