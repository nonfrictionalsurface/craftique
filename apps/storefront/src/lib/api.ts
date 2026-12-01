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

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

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

let inFlightRefresh: Promise<boolean> | null = null;

async function trySilentRefresh(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!readCsrfCookie()) return false;
  if (!inFlightRefresh) {
    inFlightRefresh = fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

function buildClientHeaders(init?: RequestInit & { idempotencyKey?: string }): Headers {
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
  return headers;
}

export async function clientApi<T>(
  path: string,
  init?: RequestInit & { idempotencyKey?: string }
): Promise<ApiEnvelope<T>> {
  const doFetch = () =>
    fetch(`/api/v1${path}`, {
      ...init,
      headers: buildClientHeaders(init),
      credentials: "same-origin",
    });

  let res: Response;
  try {
    res = await doFetch();
  } catch {
    notifyBackendSleeping();
    throw new ApiError("The studio backend is waking up. Please wait a moment.", 503, "WAKING");
  }

  // Silently rotate expired 15m access cookie once if the shopper has an active session
  if (
    res.status === 401 &&
    !path.startsWith("/auth/refresh") &&
    !path.startsWith("/auth/magic-link") &&
    !path.startsWith("/auth/logout")
  ) {
    const refreshed = await trySilentRefresh();
    if (refreshed) {
      res = await doFetch();
    }
  }

  if (res.status === 502 || res.status === 503 || res.status === 504) {
    notifyBackendSleeping();
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const body = payload as { message?: string; error?: string };
    const msg = body.message ?? "Something came loose. Please try again.";
    throw new ApiError(msg, res.status, body.error);
  }
  return payload as ApiEnvelope<T>;
}

export async function downloadAuthorizedPdf(
  apiPath: string,
  filename: string
): Promise<void> {
  const fetchPdf = () =>
    fetch(`/api/v1${apiPath}`, {
      method: "GET",
      credentials: "same-origin",
    });

  let res = await fetchPdf();
  if (res.status === 401) {
    const refreshed = await trySilentRefresh();
    if (refreshed) {
      res = await fetchPdf();
    }
  }
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    const body = payload as { message?: string; error?: string };
    throw new ApiError(
      body.message ?? "Please sign in again to download this document.",
      res.status,
      body.error
    );
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function formatInr(amount: string | number): string {
  const num = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(num)) return "\u20B90";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}
