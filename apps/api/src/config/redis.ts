import { Redis } from "ioredis";
import { AppError } from "../lib/errors.js";

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class RedisCircuitBreaker {
  private state: CircuitState = "CLOSED";
  private consecutiveFailures = 0;
  private openedAt = 0;

  constructor(
    public readonly client: Redis,
    private readonly options = {
      timeoutMs: 150,
      failureThreshold: 3,
      cooldownMs: 15_000,
    }
  ) {}

  getState(): CircuitState {
    if (
      this.state === "OPEN" &&
      Date.now() - this.openedAt >= this.options.cooldownMs
    ) {
      this.state = "HALF_OPEN";
    }
    return this.state;
  }

  /**
   * Executes a Redis command inside the fail-closed circuit breaker (09 §7.2).
   * Trips to OPEN after 3 consecutive timeouts (>150ms) or connection errors.
   */
  async exec<T>(op: (redis: Redis) => Promise<T>): Promise<T> {
    const current = this.getState();
    if (current === "OPEN") {
      throw new AppError(
        503,
        "SERVICE_UNAVAILABLE",
        "Temporary service protection active; please retry shortly."
      );
    }

    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race<T>([
        op(this.client),
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("REDIS_OP_TIMEOUT")),
            this.options.timeoutMs
          );
        }),
      ]);
      this.consecutiveFailures = 0;
      this.state = "CLOSED";
      return result;
    } catch {
      this.consecutiveFailures += 1;
      if (
        this.state === "HALF_OPEN" ||
        this.consecutiveFailures >= this.options.failureThreshold
      ) {
        this.state = "OPEN";
        this.openedAt = Date.now();
      }
      throw new AppError(
        503,
        "SERVICE_UNAVAILABLE",
        "Redis dependency unavailable; operation rejected fail-closed."
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async pingHealthy(): Promise<boolean> {
    try {
      const pong = await this.exec((r) => r.ping());
      return pong === "PONG";
    } catch {
      return false;
    }
  }

  forceStateForTest(state: CircuitState): void {
    this.state = state;
    this.openedAt = state === "OPEN" ? Date.now() : 0;
  }
}

export function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: false,
    connectTimeout: 2000,
  });
}