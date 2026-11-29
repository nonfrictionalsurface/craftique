export const ACTOR_TYPES = ["L2_ADMIN", "L3_SYSTEM", "CLI_OPERATOR"] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const INVENTORY_CHANGE_REASONS = [
  "ORDER_PAID",
  "MANUAL_ADJUST",
  "RESTOCK",
  "REFUND_RESTORE",
] as const;
export type InventoryChangeReason = (typeof INVENTORY_CHANGE_REASONS)[number];

export const ORDER_STATUSES = [
  "PENDING",
  "PAID",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
  "REFUNDED_OUT_OF_STOCK",
  "DISPUTED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_TYPES = [
  "STANDARD_ORDER",
  "QUOTE_DEPOSIT",
  "QUOTE_FINAL_BALANCE",
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const PAYMENT_GATEWAYS = ["STRIPE", "RAZORPAY"] as const;
export type PaymentGateway = (typeof PAYMENT_GATEWAYS)[number];

export const PAYMENT_STATUSES = [
  "INITIATED",
  "SUCCEEDED",
  "FAILED",
  "DISPUTED",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_REASONS = [
  "OUT_OF_STOCK",
  "LOCK_EXPIRED",
  "CUSTOMER_CANCELLED",
  "ADMIN_MANUAL",
  "CHARGEBACK_LOST",
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

export const REFUND_STATUSES = ["PENDING", "SUCCEEDED", "FAILED"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const CUSTOM_REQUEST_STATUSES = [
  "REQUESTED",
  "UNDER_REVIEW",
  "NEEDS_INFO",
  "QUOTED",
  "REJECTED",
  "CLOSED",
] as const;
export type CustomRequestStatus = (typeof CUSTOM_REQUEST_STATUSES)[number];

export const QUOTE_STATUSES = [
  "QUOTED",
  "REVISION_REQUESTED",
  "ACCEPTED",
  "DEPOSIT_PAID",
  "IN_PRODUCTION",
  "FINAL_PAYMENT_PENDING",
  "COMPLETED",
  "EXPIRED",
  "DISPUTED",
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const LAYOUT_STYLES = ["CLASSIC", "MINIMAL", "GRID"] as const;
export type LayoutStyle = (typeof LAYOUT_STYLES)[number];

export const POPUP_ARCHETYPES = [
  "SPLIT_EDITORIAL_MODAL",
  "FULL_BLEED_SPOTLIGHT",
  "FLOATING_CORNER_CARD",
  "COUNTDOWN_DROP_REVEAL",
  "ANNOUNCEMENT_RIBBON",
  "CUSTOM_COMMISSION_PROMPT",
] as const;
export type PopupArchetype = (typeof POPUP_ARCHETYPES)[number];

export const MOTION_PRESETS = [
  "FADE_SCALE",
  "SLIDE_UP",
  "CURTAIN_REVEAL",
  "BLUR_GLASS",
  "SPRING_CARD",
] as const;
export type MotionPreset = (typeof MOTION_PRESETS)[number];

export const POPUP_AUDIENCES = ["ALL", "GUEST_ONLY", "REGISTERED_ONLY"] as const;
export type PopupAudience = (typeof POPUP_AUDIENCES)[number];

export const POPUP_FREQUENCY_CAPS = [
  "ONCE_PER_SESSION",
  "ONCE_EVERY_N_DAYS",
  "ONCE_EVER",
] as const;
export type PopupFrequencyCap = (typeof POPUP_FREQUENCY_CAPS)[number];

export const WEBHOOK_EVENT_STATUSES = [
  "QUEUED",
  "PROCESSED",
  "FAILED_DLQ",
] as const;
export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

export const REVALIDATE_TAGS = [
  "theme",
  "popups",
  "products",
  "portfolio",
  "cms",
] as const;
export type RevalidateTag = (typeof REVALIDATE_TAGS)[number];