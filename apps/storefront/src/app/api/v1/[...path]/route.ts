import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000";
const PROXY_SECRET = process.env.CRAFTIQUE_PROXY_SECRET ?? "";

const FORBIDDEN_PREFIXES = ["admin", "system", "webhooks"];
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
  const { path } = await context.params;
  const rawPathname = req.nextUrl.pathname;

  // Path traversal defense
  if (
    rawPathname.includes("..") ||
    rawPathname.includes("\\") ||
    /%2e/i.test(req.url) ||
    path.some((seg) => seg === ".." || seg.includes("\\") || seg.includes("/"))
  ) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Malformed proxy path." },
      { status: 400 }
    );
  }

  // Surface fence: Storefront can NEVER reach /admin/*, /system/*, or /webhooks/*
  const firstSegment = (path[0] ?? "").toLowerCase();
  if (FORBIDDEN_PREFIXES.includes(firstSegment)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Route is not accessible from the storefront surface." },
      { status: 403 }
    );
  }

  const targetUrl = new URL(`/v1/${path.join("/")}`, API_INTERNAL_URL);
  targetUrl.search = req.nextUrl.search;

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

  forwardHeaders.set("x-craftique-proxy-secret", PROXY_SECRET);
  forwardHeaders.set("x-craftique-surface", "storefront");
  forwardHeaders.set("x-craftique-client-ip", clientIp);
  forwardHeaders.set("x-request-id", crypto.randomUUID());

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const bodyBuffer = hasBody ? await req.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method: req.method,
    headers: forwardHeaders,
    body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
    redirect: "manual",
    cache: "no-store",
  });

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