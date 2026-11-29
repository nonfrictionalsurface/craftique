export class AdminApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

export interface AdminApiResult<T> {
  data: T;
  etag: string | null;
  status: number;
  cacheWarning: string | null;
}

export async function adminApi<T>(
  path: string,
  init?: RequestInit & { ifMatch?: string; idempotencyKey?: string }
): Promise<AdminApiResult<T>> {
  const headers = new Headers(init?.headers);
  headers.set("x-requested-with", "XMLHttpRequest");

  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (init?.ifMatch) {
    headers.set("if-match", init.ifMatch);
  }
  if (init?.idempotencyKey) {
    headers.set("idempotency-key", init.idempotencyKey);
  }

  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  const payload = (await res.json().catch(() => ({}))) as {
    data?: T;
    error?: string;
    message?: string;
    meta?: { cacheSync?: string; warning?: string };
  };

  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      payload.error ?? "REQUEST_FAILED",
      payload.message ?? `Request failed (${res.status})`
    );
  }

  return {
    data: payload.data as T,
    etag: res.headers.get("etag"),
    status: res.status,
    cacheWarning:
      res.status === 207 || payload.meta?.cacheSync === "FAILED"
        ? payload.meta?.warning ??
          "Saved to database, but instant storefront revalidation failed. Cache refreshes within 60s."
        : null,
  };
}

export function toEtag(updatedAt: string): string {
  return `"${updatedAt}"`;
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