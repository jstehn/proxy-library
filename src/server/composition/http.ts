import {
  platformFetch,
  withRateLimit,
  withRetry,
  withTimeout,
  withUserAgent,
  type Fetch,
} from "@/shared/http";
import type { Clock } from "@/shared/kernel";
import { realSleep } from "@/shared/runtime";
import { recordHttpEvent } from "../observability";

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const BULK_DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
const MAX_RETRY_AFTER_MS = 30_000;

/**
 * Builds the observed fetch client and rate-limited politeFetch wrapper for external gateways
 * (design doc 04, rule 10).
 */
export function createHttpClients(appUrl: string, clock: Clock) {
  const timedFetch: Fetch = async (url, init) => {
    const startMs = performance.now();
    let status: number | null = null;
    try {
      const response = await platformFetch(url, init);
      status = response.status;
      return response;
    } finally {
      let host = "unknown";
      try {
        host = new URL(url).host || "unknown";
      } catch {
        // Leave host as "unknown" when URL parsing fails.
      }
      recordHttpEvent({ host, durationMs: performance.now() - startMs, status });
    }
  };

  const userAgent = `ProxyLibrary/1.0 (self-hosted playgroup app; ${appUrl})`;

  function politeFetch(perSecond: number, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Fetch {
    const timedOut = withTimeout(timeoutMs)(timedFetch);
    const withRetries = withRetry({
      attempts: 3,
      sleep: realSleep,
      maxRetryAfterMs: MAX_RETRY_AFTER_MS,
    })(timedOut);
    const limited = withRateLimit({ perSecond, clock, sleep: realSleep })(withRetries);
    return withUserAgent(userAgent)(limited);
  }

  return { timedFetch, politeFetch };
}
