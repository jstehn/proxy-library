// The Node.js half of `src/instrumentation.ts` (design doc 78). It is only imported when the
// server runs on Node, so its imports (pino, `node:crypto`, the database) never reach the Edge
// runtime's bundle.
import type { Instrumentation } from "next";
import { loadConfig } from "@/shared/config";
import { configureLogging, createLogger } from "@/shared/logger";
import { captureServerError } from "@/server/error-capture";
import { currentOperation } from "@/server/observability";

/** Sets the log level and format from config, so even the first request's lines come out right. */
export function registerOnNode(): void {
  configureLogging(loadConfig().logging);
}

/** Logs an uncaught server error once, with its digest, and stores it in its error group. */
export function captureRequestError(
  ...[error, request, context]: Parameters<Instrumentation.onRequestError>
): void {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String(error.digest)
      : undefined;
  createLogger("http").error("request failed", {
    method: request.method,
    // The route's pattern (`/d/[token]`), never the address itself: addresses can hold share
    // tokens and invite codes.
    route: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    digest,
    error,
  });
  // …and stored in its error group (step 2), labelled like the operation it broke: the action's
  // or tool's own label when its wrapper is still running, else `page:/decks/[id]`.
  const kind = context.routeType === "render" ? "page" : context.routeType;
  captureServerError(error, {
    label: currentOperation()?.label ?? `${kind}:${context.routePath}`,
    path: context.routePath,
  });
}
