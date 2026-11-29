import type { FastifyServerOptions } from "fastify";

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*[a-zA-Z]/g;
const CONTROL_NL_RE = /[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
const EMAIL_RE = /\b([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g;
const PHONE_RE = /(\+?91[-\s]?)?\b(\d{6})(\d{4})\b/g;

export function sanitizeLogString(input: string): string {
  return input
    .replace(ANSI_ESCAPE_RE, "")
    .replace(CONTROL_NL_RE, " ")
    .replace(EMAIL_RE, "$1***@$2")
    .replace(PHONE_RE, (_m, prefix: string | undefined, _head: string, tail: string) => {
      return `${prefix ?? ""}******${tail}`;
    });
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[MAX_DEPTH]";
  if (typeof value === "string") return sanitizeLogString(value);
  if (Array.isArray(value)) return value.map((v) => sanitizeLogValue(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/pass|secret|token|cookie|authorization|privatekey/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function createLoggerConfig(level: string = "info"): FastifyServerOptions["logger"] {
  return {
    level,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'req.headers["x-craftique-proxy-secret"]',
        'req.headers["x-ssr-internal-key"]',
        'req.headers["x-system-api-key"]',
        "password",
        "token",
        "accessToken",
      ],
      censor: "[REDACTED]",
    },
    formatters: {
      log(obj: Record<string, unknown>) {
        return sanitizeLogValue(obj) as Record<string, unknown>;
      },
    },
  };
}