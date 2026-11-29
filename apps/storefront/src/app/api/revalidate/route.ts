import crypto from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { RevalidatePayloadSchema } from "@craftique/shared";

const REVALIDATE_SECRET = process.env.REVALIDATE_SECRET ?? "";
const MAX_SKEW_SECONDS = 60;

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a, "utf8").digest();
  const hb = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const secret = req.headers.get("x-revalidate-secret") ?? "";
  const tsRaw = req.headers.get("x-revalidate-timestamp") ?? "";
  const ts = Number.parseInt(tsRaw, 10);
  const now = Math.floor(Date.now() / 1000);

  if (!REVALIDATE_SECRET || !secret || !safeEqual(secret, REVALIDATE_SECRET)) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_SECONDS) {
    return NextResponse.json({ error: "UNAUTHORIZED", message: "Stale timestamp." }, { status: 401 });
  }

  try {
    const body = RevalidatePayloadSchema.parse(await req.json());
    for (const tag of body.tags) {
      revalidateTag(tag);
    }
    return NextResponse.json({ revalidated: true, tags: body.tags }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
}