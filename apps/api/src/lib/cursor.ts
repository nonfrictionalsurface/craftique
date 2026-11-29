import { z } from "zod";
import { AppError } from "./errors.js";

export type ProductSortMode = "newest" | "price_asc" | "price_desc";

const ProductCursorPayloadSchema = z.discriminatedUnion("sort", [
  z
    .object({
      sort: z.literal("newest"),
      createdAt: z.string().datetime(),
      id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      sort: z.literal("price_asc"),
      price: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/),
      id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      sort: z.literal("price_desc"),
      price: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/),
      id: z.string().uuid(),
    })
    .strict(),
]);

export type ProductCursorPayload = z.infer<typeof ProductCursorPayloadSchema>;

export function encodeProductCursor(payload: ProductCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeProductCursor(
  rawCursor: string,
  expectedSort: ProductSortMode
): ProductCursorPayload {
  try {
    const json = Buffer.from(rawCursor, "base64url").toString("utf8");
    const parsed = ProductCursorPayloadSchema.parse(JSON.parse(json));
    if (parsed.sort !== expectedSort) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Cursor sort mode '${parsed.sort}' does not match requested sort '${expectedSort}'.`
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(400, "VALIDATION_ERROR", "Invalid or malformed pagination cursor.");
  }
}