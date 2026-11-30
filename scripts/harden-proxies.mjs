import fs from "node:fs";
import path from "node:path";

function buildProxyRoute(surface, forbiddenPrefixes) {
  return `import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

function normalizeBaseUrl(raw: string | undefined): string {
  const cleaned = (raw ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\\/+$/, "");
  if (!cleaned) return "http://127.0.0.1:4000";
  return /^https?:\\/\\//i.test(cleaned) ? cleaned : \`https://\${cleaned}\`;
}

function cleanSecret(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
}

const FORBIDDEN_PREFIXES = ${JSON.stringify(forbiddenPrefixes)};
const STRIPPED_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "x-craftique-proxy-secret",
  "x-craftique-surface",
  "x-craftique-client-ip",
  "x-ssr-internal-key",
  "x-system-api-key",
  "x-middleware-subrequest",
]);

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path: segments } = await context.params;
  const rawPathname = req.nextUrl.pathname;

  if (
    rawPathname.includes("..") ||
    rawPathname.includes("\\\\") ||
    /%2e/i.test(req.url) ||
    segments.some((seg) => seg === ".." || seg.includes("\\\\") || seg.includes("/"))
  ) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Malformed proxy path." },
      { status: 400 }
    );
  }

  const firstSegment = (segments[0] ?? "").toLowerCase();
  if (FORBIDDEN_PREFIXES.includes(firstSegment)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Route is not accessible from the ${surface} surface." },
      { status: 403 }
    );
  }

  const apiBase = normalizeBaseUrl(process.env.API_INTERNAL_URL);
  const proxySecret = cleanSecret(process.env.CRAFTIQUE_PROXY_SECRET);

  let targetUrl: URL;
  try {
    targetUrl = new URL(\`/v1/\${segments.join("/")}\`, apiBase);
    targetUrl.search = req.nextUrl.search;
  } catch {
    return NextResponse.json(
      { error: "PROXY_CONFIG_ERROR", message: "Invalid API_INTERNAL_URL configuration." },
      { status: 500 }
    );
  }

  const forwardHeaders = new Headers();
  req.headers.forEach((value, key) => {
    if (!STRIPPED_HEADERS.has(key.toLowerCase())) {
      forwardHeaders.set(key, value);
    }
  });

  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1";

  forwardHeaders.set("x-craftique-proxy-secret", proxySecret);
  forwardHeaders.set("x-craftique-surface", "${surface}");
  forwardHeaders.set("x-craftique-client-ip", clientIp);
  forwardHeaders.set("x-request-id", crypto.randomUUID());

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const bodyBuffer = hasBody ? await req.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
      redirect: "manual",
      cache: "no-store",
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Upstream fetch failed";
    return NextResponse.json(
      {
        error: "UPSTREAM_UNREACHABLE",
        message: "Studio backend is unreachable from proxy.",
        targetHost: targetUrl.host,
        reason,
      },
      { status: 502 }
    );
  }

  const resHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower !== "set-cookie" && lower !== "transfer-encoding" && lower !== "content-encoding") {
      resHeaders.set(key, value);
    }
  });

  const setCookies = upstream.headers.getSetCookie?.() ?? [];
  for (const cookie of setCookies) {
    resHeaders.append("set-cookie", cookie);
  }

  const upstreamBody = await upstream.arrayBuffer();
  return new NextResponse(upstreamBody, {
    status: upstream.status,
    headers: resHeaders,
  });
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
`;
}

// 1. Update both /api/v1/[...path]/route.ts proxies
fs.writeFileSync(
  path.resolve("apps/storefront/src/app/api/v1/[...path]/route.ts"),
  buildProxyRoute("storefront", ["admin", "system", "webhooks"]),
  "utf8"
);
fs.writeFileSync(
  path.resolve("apps/admin/src/app/api/v1/[...path]/route.ts"),
  buildProxyRoute("admin", ["system", "webhooks"]),
  "utf8"
);

// 2. Normalize API_INTERNAL_URL & CRAFTIQUE_PROXY_SECRET in storefront /api/health/route.ts
const healthPath = path.resolve("apps/storefront/src/app/api/health/route.ts");
let healthSrc = fs.readFileSync(healthPath, "utf8");
healthSrc = healthSrc.replace(
  /const API_INTERNAL_URL = process\.env\.API_INTERNAL_URL \?\? "http:\/\/127\.0\.0\.1:4000";\r?\nconst PROXY_SECRET = process\.env\.CRAFTIQUE_PROXY_SECRET \?\? "";/,
  `const rawApiUrl = (process.env.API_INTERNAL_URL ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\\/+$/, "");
const API_INTERNAL_URL = !rawApiUrl ? "http://127.0.0.1:4000" : /^https?:\\/\\//i.test(rawApiUrl) ? rawApiUrl : \`https://\${rawApiUrl}\`;
const PROXY_SECRET = (process.env.CRAFTIQUE_PROXY_SECRET ?? "").trim().replace(/^["']+|["']+$/g, "").trim();`
);
fs.writeFileSync(healthPath, healthSrc, "utf8");

// 3. Normalize API_INTERNAL_URL & SSR_INTERNAL_KEY in storefront src/lib/api.ts
const libApiPath = path.resolve("apps/storefront/src/lib/api.ts");
let libApiSrc = fs.readFileSync(libApiPath, "utf8");
libApiSrc = libApiSrc.replace(
  /const API_INTERNAL_URL = process\.env\.API_INTERNAL_URL \?\? "http:\/\/127\.0\.0\.1:4000";\r?\nconst SSR_INTERNAL_KEY = process\.env\.SSR_INTERNAL_KEY \?\? "";/,
  `const rawApiUrl = (process.env.API_INTERNAL_URL ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\\/+$/, "");
const API_INTERNAL_URL = !rawApiUrl ? "http://127.0.0.1:4000" : /^https?:\\/\\//i.test(rawApiUrl) ? rawApiUrl : \`https://\${rawApiUrl}\`;
const SSR_INTERNAL_KEY = (process.env.SSR_INTERNAL_KEY ?? "").trim().replace(/^["']+|["']+$/g, "").trim();`
);
fs.writeFileSync(libApiPath, libApiSrc, "utf8");

console.log("Hardened storefront & admin proxies successfully.");