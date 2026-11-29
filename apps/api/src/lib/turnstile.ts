import { AppError } from "./errors.js";

export interface TurnstileVerifyInput {
  token: string;
  remoteIp: string;
  expectedAction: string;
  expectedHostname?: string;
}

export interface TurnstileVerifier {
  verify(input: TurnstileVerifyInput): Promise<void>;
}

/**
 * Production Cloudflare Turnstile verifier (09 §4):
 * 3-second timeout, fail-closed, validates success === true, action, and hostname.
 */
export class CloudflareTurnstileVerifier implements TurnstileVerifier {
  constructor(private readonly secretKey: string) {}

  async verify(input: TurnstileVerifyInput): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const form = new URLSearchParams();
      form.set("secret", this.secretKey);
      form.set("response", input.token);
      form.set("remoteip", input.remoteIp);

      const res = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: form,
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        throw new AppError(400, "VALIDATION_ERROR", "Bot verification failed.");
      }

      const data = (await res.json()) as {
        success?: boolean;
        action?: string;
        hostname?: string;
      };

      if (
        data.success !== true ||
        data.action !== input.expectedAction ||
        (input.expectedHostname && data.hostname !== input.expectedHostname)
      ) {
        throw new AppError(400, "VALIDATION_ERROR", "Bot verification challenge rejected.");
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(400, "VALIDATION_ERROR", "Bot verification unavailable; request rejected fail-closed.");
    } finally {
      clearTimeout(timer);
    }
  }
}

export class MockTurnstileVerifier implements TurnstileVerifier {
  public failNext = false;

  async verify(input: TurnstileVerifyInput): Promise<void> {
    if (this.failNext || input.token === "INVALID_TOKEN") {
      this.failNext = false;
      throw new AppError(400, "VALIDATION_ERROR", "Bot verification challenge rejected.");
    }
  }

  clear(): void {
    this.failNext = false;
  }
}