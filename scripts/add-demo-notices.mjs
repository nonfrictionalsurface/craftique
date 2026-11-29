import fs from "node:fs";
import path from "node:path";

const layoutPath = path.resolve("apps/storefront/src/app/layout.tsx");
if (fs.existsSync(layoutPath)) {
  let layout = fs.readFileSync(layoutPath, "utf8");
  if (!layout.includes("demo-notice.css")) {
    layout = layout.replace(
      /(import\s+["'][^"']*globals\.css["'];?)/,
      '$1\nimport "@/styles/demo-notice.css";'
    );
  }
  if (!layout.includes("DemoRouteNotice")) {
    layout = layout.replace(
      /(import\s+["']@\/styles\/demo-notice\.css["'];?)/,
      '$1\nimport { DemoRouteNotice } from "@/components/DemoRouteNotice";'
    );
    layout = layout.replace(/(\{children\})/, "<DemoRouteNotice />\n        $1");
  }
  fs.writeFileSync(layoutPath, layout, "utf8");
  console.log("Updated:", layoutPath);
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const files = walk(path.resolve("apps/storefront/src"));
for (const file of files) {
  const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
  const isSignup = /(login|signup|register|auth)/i.test(rel);
  const isPayment = /(checkout|payment|custom)/i.test(rel);
  if (!isSignup && !isPayment) continue;

  let src = fs.readFileSync(file, "utf8");
  if (src.includes("DemoNotice") || !src.includes("<form")) continue;

  const variant = isPayment ? "payment" : "signup";
  const importLine = 'import { DemoNotice } from "@/components/DemoNotice";\n';

  if (src.startsWith('"use client";') || src.startsWith("'use client';")) {
    src = src.replace(/^(['"]use client['"];?\r?\n)/, `$1${importLine}`);
  } else {
    src = importLine + src;
  }

  // Place inline notice right before the submit button inside the form
  const submitBtnRe = /([ \t]*<button[^>]*type=["']submit["'][^>]*>)/;
  if (submitBtnRe.test(src)) {
    src = src.replace(submitBtnRe, `      <DemoNotice variant="${variant}" />\n$1`);
    fs.writeFileSync(file, src, "utf8");
    console.log(`Injected inline <DemoNotice variant="${variant}" /> into:`, rel);
  }
}