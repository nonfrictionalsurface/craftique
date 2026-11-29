import type { RevalidateTag } from "@craftique/shared";
import type { AppEnv } from "../config/env.js";

export interface RevalidateResult {
  ok: boolean;
  error?: string;
}

export interface StorefrontRevalidator {
  revalidate(tags: RevalidateTag[]): Promise<RevalidateResult>;
}

/**
 * Signed internal cache revalidation caller (09 §5.1):
 * Sends X-Revalidate-Secret + X-Revalidate-Timestamp (<= 60s skew window) to Next.js /api/revalidate.
 * Never throws so Admin routes can return 207 Multi-Status gracefully if edge revalidation fails.
 */
export class HttpStorefrontRevalidator implements StorefrontRevalidator {
  constructor(private readonly env: AppEnv) {}

  async revalidate(tags: RevalidateTag[]): Promise<RevalidateResult> {
    if (tags.length === 0) return { ok: true };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${this.env.STOREFRONT_ORIGIN}/api/revalidate`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-revalidate-secret": this.env.REVALIDATE_SECRET,
          "x-revalidate-timestamp": String(Math.floor(Date.now() / 1000)),
        },
        body: JSON.stringify({ tags }),
        redirect: "manual",
        signal: controller.signal,
      });
      if (!res.ok) {
        return { ok: false, error: `HTTP_${res.status}` };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "REVALIDATE_FAILED",
      };
    } finally {
      clearTimeout(timer);
    }
  }
}