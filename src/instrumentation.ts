// Next.js calls this file's functions itself (node_modules/next/dist/docs/01-app/03-api-reference/
// 03-file-conventions/instrumentation.md). Design doc 78:
// - `register` runs once when the server starts: it sets the log level and format from config.
// - `onRequestError` runs for every error a page, route handler, server action or proxy throws.
//   It is the one place each uncaught server error is logged, with the digest the error page
//   shows the player, so "I got reference 1234" leads straight to the stack. It also stores the
//   error in its error group, for Admin → Diagnostics.
//
// Next builds this file for the Edge runtime too (the proxy can run there), which has no Node
// streams or `node:crypto`. Next replaces `process.env.NEXT_RUNTIME` with each runtime's name
// while bundling, so the Node-only import below is left out of the Edge build. A helper that read
// it at run time would hide that from the bundler, hence the direct test.
import type { Instrumentation } from "next";

export async function register(): Promise<void> {
  // eslint-disable-next-line no-restricted-properties -- the bundler must see this test (above)
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerOnNode } = await import("./instrumentation-node");
    registerOnNode();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (...details) => {
  // eslint-disable-next-line no-restricted-properties -- the bundler must see this test (above)
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { captureRequestError } = await import("./instrumentation-node");
    captureRequestError(...details);
  }
};
