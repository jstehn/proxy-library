// Browser error ingestion with per-player rate limiting and size caps (design doc 78, §5 & inv. 5).
import type { Actor } from "@/modules/accounts";
import { err, ok, type Clock, type Result } from "@/shared/kernel";
import type { ErrorRecorder } from "./error-recorder";

export const MAX_BROWSER_REPORT_BYTES = 8 * 1024;
const MAX_REPORTS_PER_MINUTE = 20;
const WINDOW_MS = 60_000;
const MAX_TRACKED_USERS = 1_000;

export type BrowserErrorReport = Readonly<{
  name?: string;
  message: string;
  stack?: string;
  path?: string;
}>;

export type BrowserErrorRejection =
  Readonly<{ kind: "RateLimited" }> | Readonly<{ kind: "TooLarge" }>;

export type BrowserErrorReporterDependencies = Readonly<{
  recorder: ErrorRecorder;
  clock: Clock;
}>;

function cleanPath(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === "") return "/";
  const trimmed = raw.trim();
  const withoutQuery = trimmed.split("?")[0]?.split("#")[0] ?? "/";
  const normalized = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  return normalized.slice(0, 120);
}

export function makeBrowserErrorReporter(dependencies: BrowserErrorReporterDependencies) {
  const { recorder, clock } = dependencies;
  const windows = new Map<string, number[]>();

  function allowFor(userId: string, nowMs: number): boolean {
    const cutoff = nowMs - WINDOW_MS;
    const recent = (windows.get(userId) ?? []).filter((timestamp) => timestamp > cutoff);
    if (recent.length >= MAX_REPORTS_PER_MINUTE) {
      windows.set(userId, recent);
      return false;
    }
    recent.push(nowMs);
    if (!windows.has(userId) && windows.size >= MAX_TRACKED_USERS) {
      const oldestKey = windows.keys().next().value;
      if (oldestKey !== undefined) windows.delete(oldestKey);
    }
    windows.set(userId, recent);
    return true;
  }

  function reportBrowserError(
    actor: Actor,
    input: BrowserErrorReport,
  ): Result<void, BrowserErrorRejection> {
    const byteSize =
      (input.name?.length ?? 0) +
      input.message.length +
      (input.stack?.length ?? 0) +
      (input.path?.length ?? 0);
    if (byteSize > MAX_BROWSER_REPORT_BYTES) return err({ kind: "TooLarge" });

    const nowMs = clock.now().getTime();
    if (!allowFor(actor.userId, nowMs)) return err({ kind: "RateLimited" });

    const path = cleanPath(input.path);
    const error = new Error(input.message.slice(0, 500));
    error.name = (input.name?.trim() || "Error").slice(0, 80);
    error.stack = input.stack?.slice(0, 7_000);

    recorder.capture(error, {
      source: "browser",
      label: `browser:${path}`,
      requestId: null,
      userId: actor.userId,
      path,
    });
    return ok();
  }

  return { reportBrowserError };
}

export type BrowserErrorReporter = ReturnType<typeof makeBrowserErrorReporter>;
