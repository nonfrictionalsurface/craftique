import crypto from "node:crypto";
import type { PaymentGateway } from "@craftique/shared";
import { toPaisa } from "@craftique/shared";
import { AppError } from "./errors.js";
import { safeEqual } from "./crypto.js";

export type NormalizedWebhookEventType =
  | "PAYMENT_SUCCEEDED"
  | "PAYMENT_FAILED"
  | "DISPUTE_CREATED"
  | "DISPUTE_WON"
  | "DISPUTE_LOST"
  | "IGNORED";

export interface VerifiedWebhookEvent {
  eventId: string;
  gateway: PaymentGateway;
  rawEventType: string;
  normalizedType: NormalizedWebhookEventType;
  gatewaySessionId?: string;
  gatewayTxId?: string;
  amountPaisa?: bigint;
  currency?: string;
}

export interface CreateCheckoutSessionInput {
  gateway: PaymentGateway;
  referenceId: string;
  referenceNumber: string;
  amountInr: string;
  currency: "INR";
  successUrl: string;
  cancelUrl: string;
  customerEmail: string;
}

export interface CreateRefundInput {
  gateway: PaymentGateway;
  gatewayTxId: string;
  amountInr: string;
  reason: string;
  idempotencyKey: string;
}

export interface PaymentProvider {
  createCheckoutSession(
    input: CreateCheckoutSessionInput
  ): Promise<{ gatewaySessionId: string; checkoutUrl: string }>;
  createRefund(input: CreateRefundInput): Promise<{ gatewayRefundId: string }>;
  verifyWebhook(
    gateway: PaymentGateway,
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
    clientIp: string
  ): VerifiedWebhookEvent;
}

const STRIPE_TOLERANCE_SECONDS = 300; // 5 minutes (09 §6)

export function signStripeWebhookPayload(
  rawBody: Buffer | string,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000)
): string {
  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${payload}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${sig}`;
}

export function signRazorpayWebhookPayload(
  rawBody: Buffer | string,
  secret: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
}

function headerStr(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string {
  const val = headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] ?? "";
  return val ?? "";
}

export function verifyStripeWebhookRaw(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
  allowedIps?: Set<string>,
  clientIp?: string
): VerifiedWebhookEvent {
  if (allowedIps && allowedIps.size > 0 && clientIp && !allowedIps.has(clientIp)) {
    throw new AppError(403, "FORBIDDEN", "Stripe webhook IP is not allowlisted.");
  }

  const sigHeader = headerStr(headers, "stripe-signature");
  if (!sigHeader) {
    throw new AppError(400, "VALIDATION_ERROR", "Missing Stripe-Signature header.");
  }

  let timestamp = 0;
  const signatures: string[] = [];
  for (const part of sigHeader.split(",")) {
    const [k, v] = part.split("=");
    if (k === "t" && v) timestamp = Number.parseInt(v, 10);
    if (k === "v1" && v) signatures.push(v);
  }

  if (!timestamp || signatures.length === 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Malformed Stripe-Signature header.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestamp) > STRIPE_TOLERANCE_SECONDS) {
    throw new AppError(400, "VALIDATION_ERROR", "Stripe webhook timestamp exceeds 5-minute replay tolerance.");
  }

  // Compute HMAC strictly over untouched raw Buffer bytes
  const expected = crypto
    .createHmac("sha256", secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`, "utf8"), rawBody]))
    .digest("hex");

  const valid = signatures.some((sig) => safeEqual(sig, expected));
  if (!valid) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid Stripe webhook signature.");
  }

  const parsed = JSON.parse(rawBody.toString("utf8")) as {
    id?: string;
    type?: string;
    data?: {
      object?: {
        id?: string;
        payment_intent?: string;
        amount_total?: number;
        amount?: number;
        currency?: string;
        status?: string;
      };
    };
  };

  if (!parsed.id || !parsed.type) {
    throw new AppError(400, "VALIDATION_ERROR", "Malformed Stripe event payload.");
  }

  const obj = parsed.data?.object ?? {};
  let normalizedType: NormalizedWebhookEventType = "IGNORED";
  if (parsed.type === "checkout.session.completed" || parsed.type === "payment_intent.succeeded") {
    normalizedType = "PAYMENT_SUCCEEDED";
  } else if (parsed.type === "payment_intent.payment_failed") {
    normalizedType = "PAYMENT_FAILED";
  } else if (parsed.type === "charge.dispute.created") {
    normalizedType = "DISPUTE_CREATED";
  } else if (parsed.type === "charge.dispute.closed") {
    normalizedType = obj.status === "won" ? "DISPUTE_WON" : "DISPUTE_LOST";
  }

  const minorAmount = obj.amount_total ?? obj.amount;
  return {
    eventId: parsed.id,
    gateway: "STRIPE",
    rawEventType: parsed.type,
    normalizedType,
    gatewaySessionId: parsed.type === "checkout.session.completed" ? obj.id : undefined,
    gatewayTxId: obj.payment_intent ?? obj.id,
    amountPaisa: minorAmount !== undefined ? BigInt(minorAmount) : undefined,
    currency: obj.currency ? obj.currency.toUpperCase() : undefined,
  };
}

export function verifyRazorpayWebhookRaw(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  secret: string
): VerifiedWebhookEvent {
  const sig = headerStr(headers, "x-razorpay-signature");
  const eventId = headerStr(headers, "x-razorpay-event-id");
  if (!sig || !eventId) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Missing X-Razorpay-Signature or x-razorpay-event-id header."
    );
  }

  // Raw untouched Buffer HMAC (zero timestamp rejection to support 24h retries / 7d Dashboard replays)
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  if (!safeEqual(sig, expected)) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid Razorpay webhook signature.");
  }

  const parsed = JSON.parse(rawBody.toString("utf8")) as {
    event?: string;
    payload?: {
      payment_link?: { entity?: { id?: string; amount?: number; currency?: string } };
      payment?: { entity?: { id?: string; amount?: number; currency?: string } };
      dispute?: { entity?: { payment_id?: string; status?: string } };
    };
  };

  if (!parsed.event) {
    throw new AppError(400, "VALIDATION_ERROR", "Malformed Razorpay webhook payload.");
  }

  let normalizedType: NormalizedWebhookEventType = "IGNORED";
  if (parsed.event === "payment_link.paid" || parsed.event === "payment.captured") {
    normalizedType = "PAYMENT_SUCCEEDED";
  } else if (parsed.event === "payment.failed") {
    normalizedType = "PAYMENT_FAILED";
  } else if (parsed.event === "payment.dispute.created") {
    normalizedType = "DISPUTE_CREATED";
  } else if (parsed.event === "payment.dispute.won") {
    normalizedType = "DISPUTE_WON";
  } else if (parsed.event === "payment.dispute.lost") {
    normalizedType = "DISPUTE_LOST";
  }

  const pl = parsed.payload?.payment_link?.entity;
  const pay = parsed.payload?.payment?.entity;
  const disp = parsed.payload?.dispute?.entity;
  const minorAmount = pay?.amount ?? pl?.amount;

  return {
    eventId,
    gateway: "RAZORPAY",
    rawEventType: parsed.event,
    normalizedType,
    gatewaySessionId: pl?.id,
    gatewayTxId: pay?.id ?? disp?.payment_id,
    amountPaisa: minorAmount !== undefined ? BigInt(minorAmount) : undefined,
    currency: (pay?.currency ?? pl?.currency)?.toUpperCase(),
  };
}

export class MockPaymentProvider implements PaymentProvider {
  public readonly stripeWebhookSecret: string;
  public readonly razorpayWebhookSecret: string;
  public readonly refundsIssued: Array<CreateRefundInput & { gatewayRefundId: string }> = [];
  public stripeAllowedIps?: Set<string>;
  public failNextRefund = false;

  constructor(opts?: {
    stripeWebhookSecret?: string;
    razorpayWebhookSecret?: string;
  }) {
    this.stripeWebhookSecret =
      opts?.stripeWebhookSecret ??
      process.env.STRIPE_WEBHOOK_SECRET ??
      "whsec_dev_craftique_stripe_secret_32bytes";
    this.razorpayWebhookSecret =
      opts?.razorpayWebhookSecret ??
      process.env.RAZORPAY_WEBHOOK_SECRET ??
      "rzp_dev_craftique_webhook_secret_32bytes";
  }

  clear(): void {
    this.refundsIssued.length = 0;
    this.stripeAllowedIps = undefined;
    this.failNextRefund = false;
  }

  async createCheckoutSession(
    input: CreateCheckoutSessionInput
  ): Promise<{ gatewaySessionId: string; checkoutUrl: string }> {
    const prefix = input.gateway === "STRIPE" ? "cs_test" : "plink_test";
    const gatewaySessionId = `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
    let checkoutUrl: string;
    if (process.env.NODE_ENV === "test") {
      checkoutUrl =
        input.gateway === "STRIPE"
          ? `https://checkout.stripe.com/c/pay/${gatewaySessionId}`
          : `https://rzp.io/i/${gatewaySessionId}`;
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
    }
    // Sanity-check amount parses cleanly as INR
    toPaisa(input.amountInr);
    return { gatewaySessionId, checkoutUrl };
  }

  async createRefund(input: CreateRefundInput): Promise<{ gatewayRefundId: string }> {
    if (this.failNextRefund) {
      this.failNextRefund = false;
      throw new Error("SIMULATED_GATEWAY_REFUND_FAILURE");
    }
    const prefix = input.gateway === "STRIPE" ? "re_test" : "rfnd_test";
    const gatewayRefundId = `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
    this.refundsIssued.push({ ...input, gatewayRefundId });
    return { gatewayRefundId };
  }

  verifyWebhook(
    gateway: PaymentGateway,
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
    clientIp: string
  ): VerifiedWebhookEvent {
    if (gateway === "STRIPE") {
      return verifyStripeWebhookRaw(
        rawBody,
        headers,
        this.stripeWebhookSecret,
        this.stripeAllowedIps,
        clientIp
      );
    }
    return verifyRazorpayWebhookRaw(rawBody, headers, this.razorpayWebhookSecret);
  }
}