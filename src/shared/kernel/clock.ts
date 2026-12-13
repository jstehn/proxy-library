/**
 * Port for the current time. Code never calls `new Date()` directly: it receives a Clock,
 * so tests can freeze or advance time. See ADR 0008.
 * Real implementation: `systemClock` (shared/runtime). Fakes: shared/kernel/testing.
 */
export interface Clock {
  now(): Date;
}

type RateLimiterOptions = Readonly<{
  clock: Clock;
  maxRequests: number;
  windowMs: number;
  maxKeys?: number;
}>;

/** In-memory sliding-window rate limiter keyed by an arbitrary string (user id, username, IP). */
interface RateLimiter {
  /** Records a request for `key` if under the limit; returns `false` when rate-limited. */
  allow(key: string): boolean;
}

const DEFAULT_MAX_TRACKED_KEYS = 1_000;

/** Creates a bounded in-memory sliding-window rate limiter backed by an injected Clock. */
export function makeRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { clock, maxRequests, windowMs, maxKeys = DEFAULT_MAX_TRACKED_KEYS } = options;
  const windows = new Map<string, number[]>();

  function allow(key: string): boolean {
    const nowMs = clock.now().getTime();
    const cutoff = nowMs - windowMs;
    const recent = (windows.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    if (recent.length >= maxRequests) {
      windows.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    if (!windows.has(key) && windows.size >= maxKeys) {
      const oldestKey = windows.keys().next().value;
      if (oldestKey !== undefined) windows.delete(oldestKey);
    }
    windows.set(key, recent);
    return true;
  }

  return { allow };
}
