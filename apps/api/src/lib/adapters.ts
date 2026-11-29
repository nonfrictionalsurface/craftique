import type { AppEnv } from "../config/env.js";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  meta?: Record<string, string>;
}

export interface EmailSender {
  send(msg: EmailMessage): Promise<void>;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
}

export interface GoogleOAuthAdapter {
  buildAuthorizeUrl(params: { state: string; codeChallenge: string }): string;
  exchangeCode(params: { code: string; codeVerifier: string }): Promise<GoogleProfile>;
}

export function stripEmailHeaderInjection(value: string): string {
  return value.replace(/[\r\n]/g, " ").trim();
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export class DevLogEmailSender implements EmailSender {
  async send(msg: EmailMessage): Promise<void> {
    if (process.env.NODE_ENV !== "test") {
      console.log("[DEV EMAIL]", {
        to: msg.to,
        subject: stripEmailHeaderInjection(msg.subject),
      });
    }
  }
}

export class DefaultGoogleOAuthAdapter implements GoogleOAuthAdapter {
  constructor(private readonly env: AppEnv) {}

  buildAuthorizeUrl(params: { state: string; codeChallenge: string }): string {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID ?? "dev-google-client-id";
    const redirectUri = `${this.env.STOREFRONT_ORIGIN}/api/v1/auth/google/callback`;
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", params.state);
    url.searchParams.set("code_challenge", params.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  async exchangeCode(_params: { code: string; codeVerifier: string }): Promise<GoogleProfile> {
    throw new Error("Configure GOOGLE_OAUTH_CLIENT_ID/SECRET or inject a mock GoogleOAuthAdapter.");
  }
}