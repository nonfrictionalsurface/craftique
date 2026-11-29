import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "./errors.js";

export function formatEtag(updatedAt: Date): string {
  return `"${updatedAt.toISOString()}"`;
}

export function setEtagHeader(reply: FastifyReply, updatedAt: Date): void {
  reply.header("ETag", formatEtag(updatedAt));
}

export function parseIfMatchHeader(req: FastifyRequest): Date {
  const raw = req.headers["if-match"];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "If-Match header containing the resource ETag timestamp is required."
    );
  }
  const unquoted = raw.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
  const parsed = new Date(unquoted);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString() !== unquoted) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "If-Match header must be a valid ISO-8601 UTC millisecond ETag."
    );
  }
  return parsed;
}

export function assertIfMatch(req: FastifyRequest, currentUpdatedAt: Date): void {
  const expected = parseIfMatchHeader(req);
  if (expected.getTime() !== currentUpdatedAt.getTime()) {
    throw new AppError(
      409,
      "STALE_DATA",
      "Resource was modified by another request. Reload latest state and retry."
    );
  }
}