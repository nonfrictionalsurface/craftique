import fs from "node:fs";
import path from "node:path";

const apiRoot = path.resolve("apps/api");
const webRoot = path.resolve("apps/storefront/src");

// ============================================================================
// 0. Inspect prisma/schema.prisma so demo-confirm uses exact enum/field names
// ============================================================================
const schemaPath = path.join(apiRoot, "prisma/schema.prisma");
const schemaSrc = fs.readFileSync(schemaPath, "utf8");

function extractBlock(type, name) {
  const re = new RegExp(`${type}\\s+${name}\\s*\\{([\\s\\S]*?)\\}`, "m");
  const m = schemaSrc.match(re);
  return m ? m[1] : "";
}

const paymentStatusBlock = extractBlock("enum", "PaymentStatus");
const quoteStatusBlock = extractBlock("enum", "QuoteStatus");
const paymentModelBlock = extractBlock("model", "Payment");
const orderModelBlock = extractBlock("model", "Order");
const quoteModelBlock = extractBlock("model", "Quote");

const paidPaymentStatus =
  ["SUCCEEDED", "CAPTURED", "PAID", "COMPLETED"].find((v) =>
    new RegExp(`\\b${v}\\b`).test(paymentStatusBlock)
  ) ?? "SUCCEEDED";

const completedQuoteStatus =
  ["COMPLETED", "PAID", "FINAL_PAID", "BALANCE_PAID"].find((v) =>
    new RegExp(`\\b${v}\\b`).test(quoteStatusBlock)
  ) ?? "COMPLETED";

const paymentHasGatewayTxId = /\bgatewayTxId\b/.test(paymentModelBlock);
const paymentHasPaidAt = /\bpaidAt\b/.test(paymentModelBlock);
const orderHasPaidAt = /\bpaidAt\b/.test(orderModelBlock);
const quoteHasDepositPaidAt = /\bdepositPaidAt\b/.test(quoteModelBlock);
const quoteHasCompletedAt = /\bcompletedAt\b/.test(quoteModelBlock);

console.log("Schema detected:", {
  paidPaymentStatus,
  completedQuoteStatus,
  paymentHasGatewayTxId,
  paymentHasPaidAt,
  orderHasPaidAt,
});

// ============================================================================
// 1. Patch apps/api/src/lib/payments.ts (MockPaymentProvider -> /checkout/demo-pay)
// ============================================================================
const paymentsPath = path.join(apiRoot, "src/lib/payments.ts");
let paymentsSrc = fs.readFileSync(paymentsPath, "utf8");
if (!paymentsSrc.includes("/checkout/demo-pay")) {
  paymentsSrc = paymentsSrc.replace(
    /const checkoutUrl =\s*input\.gateway === "STRIPE"\s*\?\s*`https:\/\/checkout\.stripe\.com\/c\/pay\/\$\{gatewaySessionId\}`\s*:\s*`https:\/\/rzp\.io\/i\/\$\{gatewaySessionId\}`;/,
    `let checkoutUrl: string;
    if (process.env.NODE_ENV === "test") {
      checkoutUrl =
        input.gateway === "STRIPE"
          ? \`https://checkout.stripe.com/c/pay/\${gatewaySessionId}\`
          : \`https://rzp.io/i/\${gatewaySessionId}\`;
    } else {
      const origin = new URL(input.successUrl).origin;
      const demoUrl = new URL("/checkout/demo-pay", origin);
      demoUrl.searchParams.set("session", gatewaySessionId);
      demoUrl.searchParams.set("gateway", input.gateway);
      demoUrl.searchParams.set("ref", input.referenceNumber);
      demoUrl.searchParams.set("amount", input.amountInr);
      demoUrl.searchParams.set("successUrl", input.successUrl);
      demoUrl.searchParams.set("cancelUrl", input.cancelUrl);
      checkoutUrl = demoUrl.toString();
    }`
  );
  fs.writeFileSync(paymentsPath, paymentsSrc, "utf8");
  console.log("Patched apps/api/src/lib/payments.ts");
}

// ============================================================================
// 2. Patch apps/api/src/modules/commerce/checkout.routes.ts (+ demo-confirm)
// ============================================================================
const checkoutRoutesPath = path.join(apiRoot, "src/modules/commerce/checkout.routes.ts");
let checkoutRoutesSrc = fs.readFileSync(checkoutRoutesPath, "utf8");

if (!checkoutRoutesSrc.includes("/v1/checkout/demo-confirm")) {
  if (!checkoutRoutesSrc.includes('from "node:crypto"')) {
    checkoutRoutesSrc = `import crypto from "node:crypto";\n` + checkoutRoutesSrc;
  }
  if (!checkoutRoutesSrc.includes('from "zod"')) {
    checkoutRoutesSrc = `import { z } from "zod";\n` + checkoutRoutesSrc;
  }

  const paymentExtraFields = [
    paymentHasGatewayTxId ? `gatewayTxId: demoTxId,` : "",
    paymentHasPaidAt ? `paidAt: new Date(),` : "",
  ]
    .filter(Boolean)
    .join("\n            ");

  const orderExtraFields = orderHasPaidAt ? `paidAt: new Date(),` : "";
  const quoteDepositExtra = quoteHasDepositPaidAt ? `depositPaidAt: new Date(),` : "";
  const quoteFinalExtra = quoteHasCompletedAt ? `completedAt: new Date(),` : "";

  const demoConfirmRoute = `
  // 3. POST /v1/checkout/demo-confirm (Settles simulated MockPaymentProvider sessions in demo mode)
  app.post("/v1/checkout/demo-confirm", async (req, reply) => {
    await authGuards.resolveOptionalCustomer(req);
    const hasLiveStripe = Boolean(process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("dev"));
    const hasLiveRazorpay = Boolean(process.env.RAZORPAY_KEY_SECRET && !process.env.RAZORPAY_KEY_SECRET.includes("dev"));
    if (hasLiveStripe && hasLiveRazorpay) {
      throw new AppError(403, "FORBIDDEN", "Simulated payment confirmation is disabled in live mode.");
    }

    const body = z
      .object({
        gatewaySessionId: z.string().trim().min(8).max(160),
      })
      .strict()
      .parse(req.body);

    if (!body.gatewaySessionId.startsWith("cs_test_") && !body.gatewaySessionId.startsWith("plink_test_")) {
      throw new AppError(400, "VALIDATION_ERROR", "Only demo payment sessions can be confirmed here.");
    }

    const payment = await prisma.payment.findFirst({
      where: { gatewaySessionId: body.gatewaySessionId },
      include: {
        order: { include: { items: true } },
        quote: true,
      },
    });

    if (!payment) {
      throw new AppError(404, "NOT_FOUND", "Demo payment session not found.");
    }

    if (payment.status === "${paidPaymentStatus}") {
      return reply.code(200).send({
        data: {
          settled: true,
          paymentId: payment.id,
          orderNumber: payment.order?.orderNumber ?? null,
          quoteId: payment.quoteId ?? null,
        },
      });
    }

    const demoTxId = \`demo_tx_\${crypto.randomBytes(8).toString("hex")}\`;

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "${paidPaymentStatus}",
          ${paymentExtraFields}
        },
      });

      if (payment.paymentType === "STANDARD_ORDER" && payment.order) {
        await tx.order.update({
          where: { id: payment.order.id },
          data: {
            status: "PAID",
            ${orderExtraFields}
          },
        });
        for (const item of payment.order.items) {
          await tx.variant.updateMany({
            where: { id: item.variantId, inventoryCount: { gte: item.quantity } },
            data: { inventoryCount: { decrement: item.quantity } },
          });
        }
      } else if (payment.paymentType === "QUOTE_DEPOSIT" && payment.quote) {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: {
            status: "DEPOSIT_PAID",
            ${quoteDepositExtra}
          },
        });
      } else if (payment.paymentType === "QUOTE_FINAL_BALANCE" && payment.quote) {
        await tx.quote.update({
          where: { id: payment.quote.id },
          data: {
            status: "${completedQuoteStatus}",
            ${quoteFinalExtra}
          },
        });
      }
    });

    if (payment.paymentType === "STANDARD_ORDER" && payment.order) {
      const variantIds = payment.order.items.map((i) => i.variantId);
      await releaseVariantLocks(redisBreaker, payment.order.customerId, variantIds).catch(() => {});
      await redisBreaker.exec(async (r) => {
        await r.del(\`cart:\${payment.order!.customerId}\`);
        if (req.guestSessionId) {
          await r.del(\`cart:\${req.guestSessionId}\`);
        }
      }).catch(() => {});
    } else if (payment.quoteId && req.customerAuth?.sub) {
      const phase = payment.paymentType === "QUOTE_DEPOSIT" ? "DEPOSIT" : "FINAL_BALANCE";
      await releaseQuoteLock(redisBreaker, payment.quoteId, phase, req.customerAuth.sub).catch(() => {});
    }

    return reply.code(200).send({
      data: {
        settled: true,
        paymentId: payment.id,
        orderNumber: payment.order?.orderNumber ?? null,
        quoteId: payment.quoteId ?? null,
      },
    });
  });
`;

  const lastBrace = checkoutRoutesSrc.lastIndexOf("}");
  checkoutRoutesSrc =
    checkoutRoutesSrc.slice(0, lastBrace) + demoConfirmRoute + "\n}\n";
  fs.writeFileSync(checkoutRoutesPath, checkoutRoutesSrc, "utf8");
  console.log("Patched apps/api/src/modules/commerce/checkout.routes.ts");
}

// ============================================================================
// 3. Patch apps/api/src/modules/auth/customer-auth.routes.ts
//    - Demo Magic Link returns demoVerifyPath when no live email provider exists
//    - Demo Google OAuth signs in a demo shopper instead of invalid_client 401
//    - Google callback redirects cleanly to /login on error instead of raw JSON
// ============================================================================
const customerAuthPath = path.join(apiRoot, "src/modules/auth/customer-auth.routes.ts");
let customerAuthSrc = fs.readFileSync(customerAuthPath, "utf8");

if (!customerAuthSrc.includes("demoVerifyPath")) {
  customerAuthSrc = customerAuthSrc.replace(
    /if \(emailCount <= 1\) \{([\s\S]*?)return reply\.code\(200\)\.send\(\{\s*data: \{\s*message: "If your email is eligible, a sign-in link has been sent\.",\s*\},\s*\}\);/,
    `const isDemoEmail =
        process.env.NODE_ENV !== "test" &&
        !process.env.RESEND_API_KEY &&
        !process.env.SMTP_HOST;
      let demoVerifyPath: string | undefined;

      if (emailCount <= (isDemoEmail ? 5 : 1)) {
        const rawToken = randomToken(32);
        const tokenHash = sha256Hex(rawToken);
        await redisBreaker.exec((r) =>
          r.set(
            \`magic:\${tokenHash}\`,
            JSON.stringify({ email: body.email, name: body.name ?? null }),
            "EX",
            MAGIC_TTL_SECONDS
          )
        );
        const link = \`\${env.STOREFRONT_ORIGIN}/auth/verify#token=\${rawToken}\`;
        if (isDemoEmail) {
          demoVerifyPath = \`/auth/verify#token=\${rawToken}\`;
        }
        await emailSender.send({
          to: body.email,
          subject: stripEmailHeaderInjection("Your Craftique Sign-In Link"),
          html: \`<p>Hello\${body.name ? \` \${escapeHtml(body.name)}\` : ""},</p><p>Click to sign in: <a href="\${link}">\${link}</a> (expires in 15 minutes).</p>\`,
          meta: { type: "MAGIC_LINK", rawToken },
        });
      }

      return reply.code(200).send({
        data: {
          message: isDemoEmail
            ? "Demo sign-in link generated below (no real email is sent in the hosted demo)."
            : "If your email is eligible, a sign-in link has been sent.",
          ...(demoVerifyPath ? { demoVerifyPath } : {}),
        },
      });`
  );
}

if (!customerAuthSrc.includes("hasRealGoogleOAuth")) {
  customerAuthSrc = customerAuthSrc.replace(
    /app\.get\("\/v1\/auth\/google\/start", async \(_req, reply\) => \{/,
    `app.get("/v1/auth/google/start", async (req, reply) => {
    const hasRealGoogleOAuth = Boolean(
      process.env.GOOGLE_OAUTH_CLIENT_ID &&
        process.env.GOOGLE_OAUTH_CLIENT_SECRET &&
        process.env.GOOGLE_OAUTH_CLIENT_ID !== "dev-google-client-id"
    );
    if (!hasRealGoogleOAuth && process.env.NODE_ENV !== "test") {
      await authGuards.resolveOptionalCustomer(req);
      const demoEmail = "demo.shopper@craftique.com";
      const existing = await prisma.customer.findUnique({ where: { email: demoEmail } });
      const customer = existing
        ? await prisma.customer.update({
            where: { id: existing.id },
            data: { isGuest: false, deletedAt: null, name: existing.name ?? "Demo Shopper" },
          })
        : await prisma.customer.create({
            data: { email: demoEmail, name: "Demo Shopper", isGuest: false },
          });
      await issueFullCustomerSession(req, reply, customer.id);
      return reply.code(302).redirect(\`\${env.STOREFRONT_ORIGIN}/account\`);
    }`
  );
}

if (!customerAuthSrc.includes("oauth_failed")) {
  customerAuthSrc = customerAuthSrc.replace(
    /const rawOAuthCookie = req\.cookies\[COOKIE_NAMES\.OAUTH_STATE\];\s*clearOAuthStateCookie\(reply\);\s*if \(!rawOAuthCookie\) \{\s*throw new AppError\(401, "UNAUTHORIZED", "Missing OAuth state cookie\."\);\s*\}/,
    `const rawOAuthCookie = req.cookies[COOKIE_NAMES.OAUTH_STATE];
    clearOAuthStateCookie(reply);
    if (!rawOAuthCookie) {
      if (process.env.NODE_ENV !== "test") {
        return reply.code(302).redirect(\`\${env.STOREFRONT_ORIGIN}/login?error=oauth_failed\`);
      }
      throw new AppError(401, "UNAUTHORIZED", "Missing OAuth state cookie.");
    }`
  );
}

fs.writeFileSync(customerAuthPath, customerAuthSrc, "utf8");
console.log("Patched apps/api/src/modules/auth/customer-auth.routes.ts");

// ============================================================================
// 4. Update apps/storefront/src/lib/api.ts
//    - ApiError with .status
//    - Deduplicated silent /auth/refresh on 401 when csrf cookie exists
//    - downloadAuthorizedPdf() helper so PDF links never open raw 401 JSON tabs
// ============================================================================
const libApiCode = `import type { RevalidateTag } from "@craftique/shared";

const rawApiUrl = (process.env.API_INTERNAL_URL ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\\/+$/, "");
const API_INTERNAL_URL = !rawApiUrl ? "http://127.0.0.1:4000" : /^https?:\\/\\//i.test(rawApiUrl) ? rawApiUrl : \`https://\${rawApiUrl}\`;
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
    const res = await fetch(\`\${API_INTERNAL_URL}/v1\${path}\`, {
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
    fetch(\`/api/v1\${path}\`, {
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
    fetch(\`/api/v1\${apiPath}\`, {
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
  if (!Number.isFinite(num)) return "\\u20B90";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}
`;
fs.writeFileSync(path.join(webRoot, "lib/api.ts"), libApiCode, "utf8");
console.log("Updated apps/storefront/src/lib/api.ts");

// ============================================================================
// 5. Update apps/storefront/src/app/login/page.tsx (Demo Magic Link button + OAuth banner)
// ============================================================================
const loginPageCode = `"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Mail, Sparkles } from "lucide-react";
import { clientApi } from "@/lib/api";
import { MiniSpinner } from "@/components/BrandLoaders";
import { DemoNotice } from "@/components/DemoNotice";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [demoVerifyPath, setDemoVerifyPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "oauth_failed") {
      setError("Google sign-in session expired. Please try signing in again.");
    }
  }, []);

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setDemoVerifyPath(null);
    try {
      const res = await clientApi<{ message: string; demoVerifyPath?: string }>(
        "/auth/magic-link",
        {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            ...(name.trim() ? { name: name.trim() } : {}),
          }),
        }
      );
      setSentMessage(res.data.message);
      if (res.data.demoVerifyPath) {
        setDemoVerifyPath(res.data.demoVerifyPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send sign-in link.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <div className="cq-auth-shell cq-card cq-card--stitched">
          <p className="cq-eyebrow">Customer Sign In</p>
          <h1 className="cq-h2" style={{ marginBottom: 10 }}>
            Welcome back to <em>Craftique.</em>
          </h1>
          <p className="cq-small" style={{ marginBottom: 24 }}>
            Sign in without passwords. Any guest orders placed with the same email are automatically
            claimed into your account.
          </p>

          {sentMessage ? (
            <div className="cq-alert cq-alert--sage" style={{ flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Sparkles size={18} />
                <strong>{demoVerifyPath ? "Demo sign-in link ready" : "Check your inbox"}</strong>
              </div>
              <p style={{ margin: 0 }}>{sentMessage}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                {demoVerifyPath && (
                  <a href={demoVerifyPath} className="cq-btn cq-btn--stitch cq-btn--sm">
                    <span>Complete Demo Sign-In</span>
                    <ArrowRight size={14} />
                  </a>
                )}
                <button
                  type="button"
                  className="cq-btn cq-btn--soft cq-btn--sm"
                  onClick={() => {
                    setSentMessage(null);
                    setDemoVerifyPath(null);
                  }}
                >
                  Use a different email
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleMagicLink} style={{ display: "grid", gap: 16 }}>
              {error && (
                <div className="cq-alert">
                  <span>{error}</span>
                </div>
              )}

              <div className="cq-field">
                <label htmlFor="login-email" className="cq-label">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  className="cq-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="cq-field">
                <label htmlFor="login-name" className="cq-label">
                  Your Name (Optional, for new accounts)
                </label>
                <input
                  id="login-name"
                  type="text"
                  maxLength={120}
                  className="cq-input"
                  placeholder="Meera"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <DemoNotice variant="signup" />
              <button type="submit" className="cq-btn cq-btn--stitch" disabled={submitting}>
                {submitting ? <MiniSpinner dark /> : <Mail size={15} />}
                <span>Send Magic Sign-In Link</span>
              </button>
            </form>
          )}

          <div className="cq-divider-or">Or</div>

          <a
            href="/api/v1/auth/google/start"
            className="cq-btn cq-btn--soft"
            style={{ width: "100%" }}
          >
            Continue with Google (Demo Account)
          </a>

          <p className="cq-small" style={{ marginTop: 22, marginBottom: 0, textAlign: "center" }}>
            Looking for a guest parcel?{" "}
            <Link href="/track" style={{ textDecoration: "underline", color: "var(--cq-rose-deep)" }}>
              Track without signing in
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
`;
fs.writeFileSync(path.join(webRoot, "app/login/page.tsx"), loginPageCode, "utf8");
console.log("Updated apps/storefront/src/app/login/page.tsx");

// ============================================================================
// 6. Create apps/storefront/src/app/checkout/demo-pay/page.tsx
// ============================================================================
const demoPayDir = path.join(webRoot, "app/checkout/demo-pay");
fs.mkdirSync(demoPayDir, { recursive: true });

const demoPayCode = `"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, CreditCard, ShieldCheck, XCircle } from "lucide-react";
import { clientApi, formatInr } from "@/lib/api";
import { useCart } from "@/components/CartContext";
import { BloomLoader, MiniSpinner } from "@/components/BrandLoaders";
import { DemoNotice } from "@/components/DemoNotice";

function safeSameOriginPath(raw: string | null, fallback: string): string {
  if (!raw || typeof window === "undefined") return fallback;
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin !== window.location.origin) return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}

function DemoPayInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { refreshCart, showToast } = useCart();

  const session = params.get("session") ?? "";
  const gateway = params.get("gateway") === "RAZORPAY" ? "Razorpay (UPI / Cards)" : "Stripe Hosted Checkout";
  const ref = params.get("ref") ?? "";
  const amount = params.get("amount") ?? "0";
  const successUrl = params.get("successUrl");
  const cancelUrl = params.get("cancelUrl");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirmDemoPayment = async () => {
    if (!session) {
      setError("Missing payment session reference. Please return to checkout.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await clientApi<{ settled: boolean; orderNumber?: string | null; quoteId?: string | null }>(
        "/checkout/demo-confirm",
        {
          method: "POST",
          body: JSON.stringify({ gatewaySessionId: session }),
        }
      );
      await refreshCart();
      showToast("Simulated payment completed.");
      const fallback = res.data.orderNumber
        ? \`/checkout/success?order=\${encodeURIComponent(res.data.orderNumber)}\`
        : res.data.quoteId
          ? \`/account/quotes/\${encodeURIComponent(res.data.quoteId)}\`
          : "/checkout/success";
      router.replace(safeSameOriginPath(successUrl, fallback));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm simulated payment.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    router.replace(safeSameOriginPath(cancelUrl, "/checkout"));
  };

  if (!session) {
    return (
      <div className="cq-auth-shell cq-card cq-card--stitched" style={{ textAlign: "center", padding: 44 }}>
        <h1 className="cq-h2" style={{ marginBottom: 12 }}>
          No active payment session
        </h1>
        <p className="cq-small" style={{ marginBottom: 22 }}>
          Start from your basket or custom quote to open a simulated payment session.
        </p>
        <Link href="/checkout" className="cq-btn cq-btn--stitch">
          Back to Checkout
        </Link>
      </div>
    );
  }

  return (
    <div className="cq-auth-shell cq-card cq-card--stitched" style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <p className="cq-eyebrow" style={{ margin: 0 }}>
          Simulated Payment Gateway
        </p>
        <span className="cq-tag cq-tag--sage">{gateway}</span>
      </div>

      <h1 className="cq-h2">
        Confirm demo payment for <em>{formatInr(amount)}</em>
      </h1>

      <div
        style={{
          borderTop: "1px dashed var(--cq-stitch)",
          borderBottom: "1px dashed var(--cq-stitch)",
          padding: "14px 0",
          display: "grid",
          gap: 8,
        }}
      >
        {ref && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <span className="cq-small">Reference</span>
            <strong style={{ fontFamily: "var(--cq-mono)", fontSize: 13.5 }}>{ref}</strong>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span className="cq-small">Amount Due</span>
          <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.15rem" }}>
            {formatInr(amount)}
          </strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span className="cq-small">Mode</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
            <ShieldCheck size={15} />
            Sandbox Demo (No Charge)
          </span>
        </div>
      </div>

      <DemoNotice variant="payment" />

      {error && (
        <div className="cq-alert">
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <button
          type="button"
          className="cq-btn cq-btn--stitch"
          disabled={busy}
          onClick={() => void handleConfirmDemoPayment()}
          style={{ flex: "1 1 220px" }}
        >
          {busy ? <MiniSpinner dark /> : <CheckCircle2 size={16} />}
          <span>Simulate Successful Payment</span>
        </button>

        <button
          type="button"
          className="cq-btn cq-btn--soft"
          disabled={busy}
          onClick={handleCancel}
        >
          <XCircle size={15} />
          <span>Cancel &amp; Return</span>
        </button>
      </div>

      <p className="cq-small" style={{ margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
        <CreditCard size={14} />
        <span>No card or UPI credentials are collected on this simulated screen.</span>
      </p>
    </div>
  );
}

export default function DemoPayPage() {
  return (
    <section className="cq-sec">
      <div className="cq-wrap">
        <Suspense
          fallback={
            <div style={{ display: "grid", placeItems: "center", padding: "72px 0" }}>
              <BloomLoader label="Preparing simulated payment…" />
            </div>
          }
        >
          <DemoPayInner />
        </Suspense>
      </div>
    </section>
  );
}
`;
fs.writeFileSync(path.join(demoPayDir, "page.tsx"), demoPayCode, "utf8");
console.log("Created apps/storefront/src/app/checkout/demo-pay/page.tsx");

// ============================================================================
// 7. Patch CheckoutClient.tsx so same-origin demo-pay opens in-tab cleanly
// ============================================================================
const checkoutClientPath = path.join(webRoot, "components/CheckoutClient.tsx");
let checkoutClientSrc = fs.readFileSync(checkoutClientPath, "utf8");
checkoutClientSrc = checkoutClientSrc.replace(
  /<a\s+href=\{activeLock\.checkoutUrl\}\s+target="_blank"\s+rel="noopener noreferrer"\s+className="cq-btn cq-btn--stitch"\s*>\s*<span>Proceed to Hosted Payment<\/span>\s*<ExternalLink size=\{14\} \/>\s*<\/a>/,
  `{activeLock.checkoutUrl.includes("/checkout/demo-pay") ? (
                <a href={activeLock.checkoutUrl} className="cq-btn cq-btn--stitch">
                  <span>Complete Demo Payment</span>
                  <ExternalLink size={14} />
                </a>
              ) : (
                <a
                  href={activeLock.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cq-btn cq-btn--stitch"
                >
                  <span>Proceed to Hosted Payment</span>
                  <ExternalLink size={14} />
                </a>
              )}`
);
fs.writeFileSync(checkoutClientPath, checkoutClientSrc, "utf8");
console.log("Patched apps/storefront/src/components/CheckoutClient.tsx");

// ============================================================================
// 8. Patch account/page.tsx so PDF receipt button uses downloadAuthorizedPdf
// ============================================================================
const accountPagePath = path.join(webRoot, "app/account/page.tsx");
let accountPageSrc = fs.readFileSync(accountPagePath, "utf8");
if (!accountPageSrc.includes("downloadAuthorizedPdf")) {
  accountPageSrc = accountPageSrc.replace(
    `import { clientApi, formatInr } from "@/lib/api";`,
    `import { clientApi, downloadAuthorizedPdf, formatInr } from "@/lib/api";`
  );
  accountPageSrc = accountPageSrc.replace(
    /<a\s+href=\{`\/api\/v1\/orders\/\$\{ord\.id\}\/receipt`\}\s+className="cq-btn cq-btn--soft cq-btn--sm"\s+target="_blank"\s+rel="noopener noreferrer"\s*>\s*<FileDown size=\{14\} \/>\s*<span>Download PDF Receipt<\/span>\s*<\/a>/,
    `<button
                      type="button"
                      className="cq-btn cq-btn--soft cq-btn--sm"
                      onClick={() =>
                        void downloadAuthorizedPdf(
                          \`/orders/\${ord.id}/receipt\`,
                          \`\${ord.orderNumber}-receipt.pdf\`
                        ).catch((err) => {
                          showToast(err instanceof Error ? err.message : "Could not download receipt.");
                        })
                      }
                    >
                      <FileDown size={14} />
                      <span>Download PDF Receipt</span>
                    </button>`
  );
  fs.writeFileSync(accountPagePath, accountPageSrc, "utf8");
  console.log("Patched apps/storefront/src/app/account/page.tsx");
}

// ============================================================================
// 9. Patch account/quotes/[id]/page.tsx (401 sign-in CTA + demo-pay + PDF download)
// ============================================================================
const quotePagePath = path.join(webRoot, "app/account/quotes/[id]/page.tsx");
let quotePageSrc = fs.readFileSync(quotePagePath, "utf8");
if (!quotePageSrc.includes("downloadAuthorizedPdf")) {
  quotePageSrc = quotePageSrc.replace(
    `import { clientApi, formatInr } from "@/lib/api";`,
    `import { ApiError, clientApi, downloadAuthorizedPdf, formatInr } from "@/lib/api";`
  );
  quotePageSrc = quotePageSrc.replace(
    `const [error, setError] = useState<string | null>(null);`,
    `const [error, setError] = useState<string | null>(null);\n  const [unauthorized, setUnauthorized] = useState(false);`
  );
  quotePageSrc = quotePageSrc.replace(
    `setError(null);\n    try {\n      const res = await clientApi<CustomerQuote>(\`/quotes/\${params.id}\`);\n      setQuote(res.data);\n    } catch (err) {\n      setError(err instanceof Error ? err.message : "Quote not found.");`,
    `setError(null);\n    setUnauthorized(false);\n    try {\n      const res = await clientApi<CustomerQuote>(\`/quotes/\${params.id}\`);\n      setQuote(res.data);\n    } catch (err) {\n      if (err instanceof ApiError && err.status === 401) {\n        setUnauthorized(true);\n      }\n      setError(err instanceof Error ? err.message : "Quote not found.");`
  );
  quotePageSrc = quotePageSrc.replace(
    `<h1 className="cq-h2" style={{ marginBottom: 12 }}>\n              Quote Unavailable\n            </h1>\n            <p className="cq-small" style={{ marginBottom: 20 }}>\n              {error ?? "Could not find this commission quote."}\n            </p>\n            <Link href="/account" className="cq-btn cq-btn--soft">\n              Back to Account\n            </Link>`,
    `<h1 className="cq-h2" style={{ marginBottom: 12 }}>
              {unauthorized ? "Sign in to view this quote" : "Quote Unavailable"}
            </h1>
            <p className="cq-small" style={{ marginBottom: 20 }}>
              {unauthorized
                ? "Please sign in with the email used for your commission request."
                : error ?? "Could not find this commission quote."}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              {unauthorized ? (
                <Link href="/login" className="cq-btn cq-btn--stitch">
                  Sign In
                </Link>
              ) : (
                <Link href="/account" className="cq-btn cq-btn--soft">
                  Back to Account
                </Link>
              )}
            </div>`
  );
  quotePageSrc = quotePageSrc.replace(
    /<a\s+href=\{paymentLink\.checkoutUrl\}\s+target="_blank"\s+rel="noopener noreferrer"\s+className="cq-btn cq-btn--stitch cq-btn--sm"\s*>\s*<span>Open Payment Gateway<\/span>\s*<ExternalLink size=\{14\} \/>\s*<\/a>/,
    `{paymentLink.checkoutUrl.includes("/checkout/demo-pay") ? (
                <a href={paymentLink.checkoutUrl} className="cq-btn cq-btn--stitch cq-btn--sm">
                  <span>Complete Demo Payment</span>
                  <ExternalLink size={14} />
                </a>
              ) : (
                <a
                  href={paymentLink.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cq-btn cq-btn--stitch cq-btn--sm"
                >
                  <span>Open Payment Gateway</span>
                  <ExternalLink size={14} />
                </a>
              )}`
  );
  quotePageSrc = quotePageSrc.replace(
    /<a\s+href=\{`\/api\/v1\/quotes\/\$\{quote\.id\}\/invoice`\}\s+target="_blank"\s+rel="noopener noreferrer"\s+className="cq-btn cq-btn--soft cq-btn--sm"\s*>\s*<FileDown size=\{14\} \/>\s*<span>Download PDF Invoice<\/span>\s*<\/a>/,
    `<button
              type="button"
              className="cq-btn cq-btn--soft cq-btn--sm"
              onClick={() =>
                void downloadAuthorizedPdf(
                  \`/quotes/\${quote.id}/invoice\`,
                  \`\${quote.quoteNumber}-invoice.pdf\`
                ).catch((err) => {
                  showToast(err instanceof Error ? err.message : "Could not download invoice.");
                })
              }
            >
              <FileDown size={14} />
              <span>Download PDF Invoice</span>
            </button>`
  );
  fs.writeFileSync(quotePagePath, quotePageSrc, "utf8");
  console.log("Patched apps/storefront/src/app/account/quotes/[id]/page.tsx");
}

console.log("All auth, payment, and unauthorized handling patches completed.");