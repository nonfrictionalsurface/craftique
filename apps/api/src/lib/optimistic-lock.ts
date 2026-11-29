import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "./errors.js";

/**
 * Formats a Prisma Timestamptz(3) Date into a canonical strong ETag ("2026-11-29T04:00:00.123Z").
 */
export function formatEtag(updatedAt: Date): string {
  return `"${updatedAt.toISOString()}"`;
}

export function setEtagHeader(reply: FastifyReply, updatedAt: Date): void {
  reply.header("ETag", formatEtag(updatedAt));
}

/**
 * Parses and validates the required If-Match header on Admin mutations (07 §4.2).
 * Missing/malformed -> 400 VALIDATION_ERROR.
 */
export function requireIfMatchDate(req: FastifyRequest): Date {
  const raw = String(req.headers["if-match"] ?? "").trim();
  if (!raw) {
    throw new AppError(400, "VALIDATION_ERROR", "If-Match ETag header is required.");
  }
  const stripped = raw.replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
  const parsed = new Date(stripped);
  if (Number.isNaN(parsed.getTime()) || !stripped.endsWith("Z")) {
    throw new AppError(400, "VALIDATION_ERROR", "Malformed If-Match ETag timestamp.");
  }
  return parsed;
}

export function assertEtagMatches(expected: Date, current: Date): void {
  if (expected.getTime() !== current.getTime()) {
    throw new AppError(
      409,
      "STALE_DATA",
      "Resource was modified concurrently. Refresh and retry with the latest ETag."
    );
  }
}