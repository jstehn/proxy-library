import { z } from "zod";
import { MAX_BROWSER_REPORT_BYTES } from "@/modules/diagnostics";
import { readPage } from "@/server/page-instance";

const BrowserErrorSchema = z.object({
  name: z.string().max(120).optional(),
  message: z.string().min(1).max(2_000),
  stack: z.string().max(MAX_BROWSER_REPORT_BYTES).optional(),
  path: z.string().max(256).optional(),
});

function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    const requestOrigin = new URL(request.url).origin;
    const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.origin === requestOrigin) return true;
    return forwardedHost !== null && parsedOrigin.host === forwardedHost;
  } catch {
    return false;
  }
}

/**
 * Ingests client-side browser errors sent via `navigator.sendBeacon` or `fetch` (design doc 78,
 * §5 & invariant 5): same-origin, signed-in players only, capped at 8 KB and 20/min per player.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return new Response("Forbidden", { status: 403 });
  }
  const { actor, capabilities } = await readPage({ allowVisitors: true });
  if (actor === null) return new Response("Sign in first", { status: 401 });

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BROWSER_REPORT_BYTES) {
    return new Response("Payload too large", { status: 413 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const parsed = BrowserErrorSchema.safeParse(parsedJson);
  if (!parsed.success) return new Response("Invalid report", { status: 400 });

  const result = capabilities.diagnostics.reportBrowserError(actor, parsed.data);
  if (!result.ok) {
    return new Response(result.error.kind, {
      status: result.error.kind === "TooLarge" ? 413 : 429,
    });
  }
  return new Response(null, { status: 204 });
}
