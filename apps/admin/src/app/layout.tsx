import React from "react";
import type { Metadata } from "next";
import "@/styles/admin.css";
import "@/styles/admin-studio.css";

export const metadata: Metadata = {
  title: "Craftique — Studio Admin",
  description: "God-Mode Studio Control Panel for Craftique.",
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}