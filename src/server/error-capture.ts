// Where the app's catch points hand thrown errors to the diagnostics recorder (design doc 78).
//
// `onRequestError` (src/instrumentation.ts) and the MCP handler can't import the container: it
// begins with `import "server-only"`, which throws outside React's server bundle. So `buildCore`
// registers its recorder here, and the catch points call `captureServerError`. An error thrown
// before the container exists waits in a short list until it does.
import type { ErrorContext, ErrorRecorder } from "@/modules/diagnostics";
import { currentOperation } from "./observability";

type PendingError = Readonly<{ thrown: unknown; context: ErrorContext }>;

const MAX_PENDING = 50;

declare global {
  // Kept on globalThis so a dev hot reload of this file doesn't forget the recorder.
  var __tcgErrorRecorder: ErrorRecorder | undefined;
  var __tcgPendingErrors: PendingError[] | undefined;
}

/** Called once by `buildCore`: from now on captured errors are stored. */
export function registerErrorRecorder(recorder: ErrorRecorder): void {
  globalThis.__tcgErrorRecorder = recorder;
  const pending = globalThis.__tcgPendingErrors ?? [];
  globalThis.__tcgPendingErrors = [];
  for (const { thrown, context } of pending) recorder.capture(thrown, context);
}

export type CaptureDetails = Readonly<{
  source?: ErrorContext["source"];
  /** The operation; defaults to the current page, action or tool call. */
  label?: string;
  /** A route pattern, never an address. */
  path?: string | null;
}>;

/**
 * Next.js throws to redirect and for `notFound()`: errors whose digest starts with `NEXT_`
 * (`NEXT_REDIRECT;…`, `NEXT_HTTP_ERROR_FALLBACK;404`). They are how the page works, not bugs.
 */
function isNextControlFlow(thrown: unknown): boolean {
  if (typeof thrown !== "object" || thrown === null || !("digest" in thrown)) return false;
  return typeof thrown.digest === "string" && thrown.digest.startsWith("NEXT_");
}

/** Store a thrown error as an occurrence of its error group. Never throws. */
export function captureServerError(thrown: unknown, details: CaptureDetails = {}): void {
  if (isNextControlFlow(thrown)) return;
  const operation = currentOperation();
  const context: ErrorContext = {
    source: details.source ?? "server",
    label: details.label ?? operation?.label ?? "unknown",
    requestId: operation?.requestId ?? null,
    userId: operation?.userId ?? null,
    path: details.path ?? null,
  };
  const recorder = globalThis.__tcgErrorRecorder;
  if (recorder !== undefined) {
    recorder.capture(thrown, context);
    return;
  }
  globalThis.__tcgPendingErrors ??= [];
  if (globalThis.__tcgPendingErrors.length < MAX_PENDING) {
    globalThis.__tcgPendingErrors.push({ thrown, context });
  }
}

/**
 * A server action's runner that captures what it throws, then throws it on. Wrapped inside
 * `wrapObservedAction`, so the capture is labelled with the action and its player.
 */
export function withErrorCapture<Args extends readonly unknown[], Return>(
  runner: (...args: Args) => Promise<Return>,
): (...args: Args) => Promise<Return> {
  return async function capturing(...args: Args): Promise<Return> {
    try {
      return await runner(...args);
    } catch (error) {
      captureServerError(error);
      throw error;
    }
  };
}
