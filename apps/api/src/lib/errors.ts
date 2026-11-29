import type { FastifyReply } from "fastify";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_MEDIA_SIGNATURE"
  | "INVALID_PACKAGING"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "LOCKED_OUT"
  | "NOT_FOUND"
  | "ITEM_LOCKED"
  | "STALE_DATA"
  | "INVALID_STATE_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "ACCOUNT_DELETION_PENDING"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface ErrorDetail {
  field: string;
  issue: string;
}

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: ErrorDetail[]
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function sendPartialCacheWarning<T>(
  reply: FastifyReply,
  data: T
): FastifyReply {
  return reply.code(207).send({
    data,
    meta: {
      cacheSync: "FAILED",
      warning:
        "Saved to database, but instant storefront revalidation failed. Public cache will refresh within 60 seconds.",
    },
  });
}