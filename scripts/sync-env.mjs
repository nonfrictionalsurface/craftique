import fs from "node:fs";
import path from "node:path";

function parseEnvFile(filePath) {
  const out = {};
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const apiEnv = parseEnvFile(path.resolve("apps/api/.env"));

const proxySecret =
  apiEnv.CRAFTIQUE_PROXY_SECRET ||
  apiEnv.PROXY_SHARED_SECRET ||
  apiEnv.PROXY_SECRET ||
  "";
const ssrKey = apiEnv.SSR_INTERNAL_KEY || "";
const revalSecret = apiEnv.REVALIDATE_SECRET || "";
const cdnBase = apiEnv.CDN_BASE_URL || "https://cdn.craftique.com";
const storefrontOrigin = apiEnv.STOREFRONT_ORIGIN || "http://localhost:3000";

console.log("API .env keys:", {
  proxyKeysFound: Object.keys(apiEnv).filter((k) => /PROXY|SSR|REVAL/i.test(k)),
  proxySecretLen: proxySecret.length,
  ssrKeyLen: ssrKey.length,
  revalSecretLen: revalSecret.length,
});

if (!proxySecret) {
  console.error("ERROR: No proxy secret found in apps/api/.env");
  process.exit(1);
}

const storefrontOut =
  [
    'API_INTERNAL_URL="http://127.0.0.1:4000"',
    `CRAFTIQUE_PROXY_SECRET="${proxySecret}"`,
    `SSR_INTERNAL_KEY="${ssrKey}"`,
    `REVALIDATE_SECRET="${revalSecret}"`,
    `NEXT_PUBLIC_CDN_BASE_URL="${cdnBase}"`,
  ].join("\n") + "\n";

const adminOut =
  [
    'API_INTERNAL_URL="http://127.0.0.1:4000"',
    `CRAFTIQUE_PROXY_SECRET="${proxySecret}"`,
    `NEXT_PUBLIC_STOREFRONT_ORIGIN="${storefrontOrigin}"`,
    `NEXT_PUBLIC_CDN_BASE_URL="${cdnBase}"`,
  ].join("\n") + "\n";

fs.writeFileSync("apps/storefront/.env.local", storefrontOut, "utf8");
fs.writeFileSync("apps/admin/.env.local", adminOut, "utf8");

const sfCheck = parseEnvFile("apps/storefront/.env.local");
const admCheck = parseEnvFile("apps/admin/.env.local");

console.log("SYNC VERIFIED:", {
  storefrontProxyMatch: sfCheck.CRAFTIQUE_PROXY_SECRET === proxySecret,
  storefrontSsrMatch: sfCheck.SSR_INTERNAL_KEY === ssrKey,
  adminProxyMatch: admCheck.CRAFTIQUE_PROXY_SECRET === proxySecret,
});

function inspectGuard(dir, needle) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) inspectGuard(full, needle);
    else if (entry.name.endsWith(".ts")) {
      const txt = fs.readFileSync(full, "utf8");
      if (txt.includes(needle)) {
        const lines = txt.split(/\r?\n/);
        const idx = lines.findIndex((l) => l.includes(needle));
        console.log("\nAPI Guard in", full);
        console.log(lines.slice(Math.max(0, idx - 15), idx + 6).join("\n"));
      }
    }
  }
}

inspectGuard("apps/api/src", "Direct API access is forbidden");