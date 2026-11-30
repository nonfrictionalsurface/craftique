import { NextResponse } from "next/server";

const rawApiUrl = (process.env.API_INTERNAL_URL ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\/+$/, "");
const API_INTERNAL_URL = !rawApiUrl ? "http://127.0.0.1:4000" : /^https?:\/\//i.test(rawApiUrl) ? rawApiUrl : `https://${rawApiUrl}`;
const PROXY_SECRET = (process.env.CRAFTIQUE_PROXY_SECRET ?? "").trim().replace(/^["']+|["']+$/g, "").trim();

const WARM_CACHE_MS = 15_000;
const SLEEP_CACHE_MS = 25_000;
const PROBE_TIMEOUT_MS = 8_000;

interface HealthSnapshot {
  ok: boolean;
  status: number;
  database: "up" | "down";
  redis: "up" | "down";
  checkedAt: number;
}

let cachedSnapshot: HealthSnapshot | null = null;
let inFlightProbe: Promise<HealthSnapshot> | null = null;

async function probeUpstream(): Promise<HealthSnapshot> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

  try {
    const res = await fetch(`${API_INTERNAL_URL}/v1/health`, {
      method: "GET",
      headers: {
        "x-craftique-proxy-secret": PROXY_SECRET,
        "x-craftique-surface": "storefront",
        "x-craftique-client-ip": "127.0.0.1",
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (res.ok) {
      return {
        ok: true,
        status: 200,
        database: "up",
        redis: "up",
        checkedAt: Date.now(),
      };
    }

    return {
      ok: false,
      status: 503,
      database: "down",
      redis: "down",
      checkedAt: Date.now(),
    };
  } catch {
    return {
      ok: false,
      status: 503,
      database: "down",
      redis: "down",
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(): Promise<NextResponse> {
  const now = Date.now();
  if (cachedSnapshot) {
    const ttl = cachedSnapshot.ok ? WARM_CACHE_MS : SLEEP_CACHE_MS;
    if (now - cachedSnapshot.checkedAt < ttl) {
      return NextResponse.json(
        {
          data: {
            status: cachedSnapshot.ok ? "ok" : "waking",
            database: cachedSnapshot.database,
            redis: cachedSnapshot.redis,
            cached: true,
          },
        },
        {
          status: cachedSnapshot.status,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }
  }

  if (!inFlightProbe) {
    inFlightProbe = probeUpstream()
      .then((snap) => {
        cachedSnapshot = snap;
        return snap;
      })
      .finally(() => {
        inFlightProbe = null;
      });
  }

  const snap = await inFlightProbe;
  return NextResponse.json(
    {
      data: {
        status: snap.ok ? "ok" : "waking",
        database: snap.database,
        redis: snap.redis,
        cached: false,
      },
    },
    {
      status: snap.status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}