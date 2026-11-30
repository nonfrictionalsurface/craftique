import type { RevalidateTag } from "@craftique/shared";

const rawApiUrl = (process.env.API_INTERNAL_URL ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\/+$/, "");
const API_INTERNAL_URL = !rawApiUrl ? "http://127.0.0.1:4000" : /^https?:\/\//i.test(rawApiUrl) ? rawApiUrl : `https://${rawApiUrl}`;
const SSR_INTERNAL_KEY = (process.env.SSR_INTERNAL_KEY ?? "").trim().replace(/^["']+|["']+$/g, "").trim();

export interface ApiEnvelope<T> {
  data: T;
  meta?: {
    limit?: number;
    hasMore?: boolean;
    nextCursor?: string | null;
  };
}

/**
 * Server-side public read fetcher using X-SSR-Internal-Key + 60s Next.js tag cache.
 * Zero cookies, zero PII — strictly for public Storefront SSR routes.
 */
export async function ssrFetch<T>(
  path: string,
  tags: RevalidateTag[]
): Promise<ApiEnvelope<T> | null> {
  try {
    const res = await fetch(`${API_INTERNAL_URL}/v1${path}`, {
      method: "GET",
      headers: {
        "x-ssr-internal-key": SSR_INTERNAL_KEY,
      },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 60, tags },
    });
    if (!res.ok) return null;
    return (await res.json()) as ApiEnvelope<T>;
  } catch {
    return null;
  }
}

export function readCsrfCookie(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("craftique_csrf="));
  return match ? decodeURIComponent(match.split("=")[1] ?? "") : "";
}

function notifyBackendSleeping(): void {
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem("cq_api_warm_until");
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent("cq:backend-sleeping"));
  }
}

/**
 * Client-side same-origin fetch through /api/v1/* with automatic X-CSRF-Token injection.
 */
export async function clientApi<T>(
  path: string,
  init?: RequestInit & { idempotencyKey?: string }
): Promise<ApiEnvelope<T>> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCsrfCookie();
    if (csrf) headers.set("x-csrf-token", csrf);
  }
  if (init?.idempotencyKey) {
    headers.set("idempotency-key", init.idempotencyKey);
  }

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...init,
      headers,
      credentials: "same-origin",
    });
  } catch {
    notifyBackendSleeping();
    throw new Error("The studio backend is waking up. Please wait a moment.");
  }

  if (res.status === 502 || res.status === 503 || res.status === 504) {
    notifyBackendSleeping();
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (payload as { message?: string }).message ??
      "Something came loose. Please try again.";
    throw new Error(msg);
  }
  return payload as ApiEnvelope<T>;
}

export function formatInr(amount: string | number): string {
  const num = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(num)) return "₹0";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}