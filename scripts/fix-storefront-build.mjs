import fs from "node:fs";
import path from "node:path";

// 1. Add 8s timeout to ssrFetch + fix double-encoded Rupee symbol in api.ts
const apiPath = path.resolve("apps/storefront/src/lib/api.ts");
let apiSrc = fs.readFileSync(apiPath, "utf8");
if (!apiSrc.includes("AbortSignal.timeout")) {
  apiSrc = apiSrc.replace(
    /next:\s*\{\s*revalidate:\s*60,\s*tags\s*\},/,
    "signal: AbortSignal.timeout(8000),\n      next: { revalidate: 60, tags },"
  );
}
apiSrc = apiSrc
  .replace(/â‚¹/g, "\u20B9")
  .replace(/â€”/g, "\u2014")
  .replace(/â€¦/g, "\u2026");
fs.writeFileSync(apiPath, apiSrc, "utf8");
console.log("Patched:", apiPath);

// 2. Fix double-encoded ellipses/dashes in account & verify pages
for (const rel of [
  "apps/storefront/src/app/account/page.tsx",
  "apps/storefront/src/app/auth/verify/page.tsx",
]) {
  const p = path.resolve(rel);
  if (fs.existsSync(p)) {
    const fixed = fs
      .readFileSync(p, "utf8")
      .replace(/â€”/g, "\u2014")
      .replace(/â€¦/g, "\u2026");
    fs.writeFileSync(p, fixed, "utf8");
    console.log("Cleaned UTF-8 symbols in:", rel);
  }
}

// 3. Raise staticPageGenerationTimeout to 180s in apps/storefront/next.config.*
const cfgCandidates = ["next.config.ts", "next.config.mjs", "next.config.js"]
  .map((f) => path.resolve("apps/storefront", f))
  .filter((f) => fs.existsSync(f));

for (const cfgPath of cfgCandidates) {
  let cfg = fs.readFileSync(cfgPath, "utf8");
  if (!cfg.includes("staticPageGenerationTimeout")) {
    if (/(const\s+nextConfig[^=]*=\s*\{)/.test(cfg)) {
      cfg = cfg.replace(/(const\s+nextConfig[^=]*=\s*\{)/, "$1\n  staticPageGenerationTimeout: 180,");
    } else if (/(export\s+default\s*\{)/.test(cfg)) {
      cfg = cfg.replace(/(export\s+default\s*\{)/, "$1\n  staticPageGenerationTimeout: 180,");
    }
    fs.writeFileSync(cfgPath, cfg, "utf8");
    console.log("Updated timeout in:", cfgPath);
  }
}