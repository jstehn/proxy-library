"use client";

const ENDPOINT = "/api/diagnostics/browser-errors";
const MAX_MESSAGE = 500;
const MAX_STACK = 6_000;

/** Sends an unhandled browser error to `/api/diagnostics/browser-errors`. Never throws. */
export function sendBrowserError(thrown: unknown): void {
  try {
    if (typeof window === "undefined") return;
    const error = thrown instanceof Error ? thrown : null;
    const message = (error?.message ?? String(thrown ?? "Unknown error")).slice(0, MAX_MESSAGE);
    if (message.trim() === "") return;
    const payload = JSON.stringify({
      name: (error?.name ?? "Error").slice(0, 80),
      message,
      stack: error?.stack?.slice(0, MAX_STACK),
      path: window.location.pathname.slice(0, 120),
    });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const sent = navigator.sendBeacon(
        ENDPOINT,
        new Blob([payload], { type: "application/json" }),
      );
      if (sent) return;
    }
    void window
      .fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      })
      .catch(() => undefined);
  } catch {
    // Reporting a browser error must never cause another error.
  }
}
