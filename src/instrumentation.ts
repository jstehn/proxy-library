// Next.js calls this file's functions itself (node_modules/next/dist/docs/01-app/03-api-reference/
// 03-file-conventions/instrumentation.md). Design doc 78:
// - `register` runs once when the server starts: it sets the log level and format from config, so
//   even the first request's lines come out right.
// - `onRequestError` runs for every error a page, route handler, server action or proxy throws.
//   It is the one place each uncaught server error is logged, with the digest the error page
//   shows the player, so "I got reference 1234" leads straight to the stack. It also stores the
//   error in its error group, for Admin → Diagnostics.
import type { Instrumentation } from "next";
import { nextRuntime } from "@/shared/config";

export async function register(): Promise<void> {
  // The proxy can run in the edge runtime, which has no Node streams for pino.
  if (nextRuntime() !== "nodejs") return;
  const { loadConfig } = await import("@/shared/config");
  const { configureLogging } = await import("@/shared/logger");
  configureLogging(loadConfig().logging);
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (nextRuntime() !== "nodejs") return;
  const { createLogger } = await import("@/shared/logger");
  const { captureServerError } = await import("@/server/error-capture");
  const { currentOperation } = await import("@/server/observability");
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
};
