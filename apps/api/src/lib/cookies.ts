import type { FastifyReply } from "fastify";
import { COOKIE_NAMES } from "../plugins/auth-context.js";

const HOST_BASE = {
  path: "/",
  secure: true,
} as const;

export function setCustomerAuthCookies(
  reply: FastifyReply,
  params: { accessToken: string; refreshToken?: string; csrfToken?: string }
): void {
  reply.setCookie(COOKIE_NAMES.CUSTOMER_ACCESS, params.accessToken, {
    ...HOST_BASE,
    httpOnly: true,
    sameSite: "lax",
    maxAge: 15 * 60,
  });
  if (params.refreshToken) {
    reply.setCookie(COOKIE_NAMES.CUSTOMER_REFRESH, params.refreshToken, {
      ...HOST_BASE,
      httpOnly: true,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
    });
  }
  if (params.csrfToken) {
    reply.setCookie(COOKIE_NAMES.CUSTOMER_CSRF, params.csrfToken, {
      ...HOST_BASE,
      httpOnly: false,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
    });
  }
}

export function clearCustomerAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAMES.CUSTOMER_ACCESS, { ...HOST_BASE, httpOnly: true, sameSite: "lax" });
  reply.clearCookie(COOKIE_NAMES.CUSTOMER_REFRESH, { ...HOST_BASE, httpOnly: true, sameSite: "lax" });
  reply.clearCookie(COOKIE_NAMES.CUSTOMER_CSRF, { ...HOST_BASE, httpOnly: false, sameSite: "lax" });
}

export function setAdminPreAuthCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(COOKIE_NAMES.ADMIN_PREAUTH, token, {
    ...HOST_BASE,
    httpOnly: true,
    sameSite: "strict",
    maxAge: 5 * 60,
  });
}

export function clearAdminPreAuthCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAMES.ADMIN_PREAUTH, { ...HOST_BASE, httpOnly: true, sameSite: "strict" });
}

export function setAdminSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(COOKIE_NAMES.ADMIN_ACCESS, token, {
    ...HOST_BASE,
    httpOnly: true,
    sameSite: "strict",
    maxAge: 4 * 60 * 60,
  });
}

export function clearAdminSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAMES.ADMIN_ACCESS, { ...HOST_BASE, httpOnly: true, sameSite: "strict" });
}

export function setOAuthStateCookie(reply: FastifyReply, signedPayload: string): void {
  reply.setCookie(COOKIE_NAMES.OAUTH_STATE, signedPayload, {
    ...HOST_BASE,
    httpOnly: true,
    sameSite: "lax",
    maxAge: 5 * 60,
  });
}

export function clearOAuthStateCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAMES.OAUTH_STATE, { ...HOST_BASE, httpOnly: true, sameSite: "lax" });
}