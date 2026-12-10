import { describe, expect, it } from "vitest";
import { testActor } from "@/modules/accounts/testing/actors";
import { err, ok, UserId } from "@/shared/kernel";
import type { ErrorContext } from "./ports";
import { makeBrowserErrorReporter, MAX_BROWSER_REPORT_BYTES } from "./browser-errors";

describe("makeBrowserErrorReporter", () => {
  it("captures browser errors with source 'browser' and sanitized path", () => {
    const captured: { thrown: unknown; context: ErrorContext }[] = [];
    const reporter = makeBrowserErrorReporter({
      recorder: {
        capture(thrown, context) {
          captured.push({ thrown, context });
        },
        flush: async () => undefined,
      },
      clock: { now: () => new Date("2026-12-10T15:00:00Z") },
    });
    const alice = testActor({ userId: UserId.of("alice") });

    const result = reporter.reportBrowserError(alice, {
      name: "TypeError",
      message: "Cannot read properties of undefined",
      stack: "TypeError: Cannot read\n    at DeckList (chunk.js:1:42)",
      path: "/decks/42?tab=mana#top",
    });

    expect(result).toEqual(ok());
    expect(captured).toHaveLength(1);
    expect(captured[0].context).toEqual({
      source: "browser",
      label: "browser:/decks/:id",
      requestId: null,
      userId: alice.userId,
      path: "/decks/:id",
    });

    // Public deck tokens are also collapsed so secrets never enter diagnostics.
    expect(
      reporter.reportBrowserError(alice, {
        message: "Token page crash",
        path: "/d/aB3dE5gH7jK9mN1pQ3sT5vX7/guide",
      }),
    ).toEqual(ok());
    expect(captured[1].context.path).toBe("/d/:id/guide");
  });

  it("rejects oversized reports and enforces 20 reports per minute per player", () => {
    let nowMs = Date.parse("2026-12-10T15:00:00Z");
    const captured: unknown[] = [];
    const reporter = makeBrowserErrorReporter({
      recorder: {
        capture(thrown) {
          captured.push(thrown);
        },
        flush: async () => undefined,
      },
      clock: { now: () => new Date(nowMs) },
    });
    const alice = testActor({ userId: UserId.of("alice") });

    expect(
      reporter.reportBrowserError(alice, {
        message: "x".repeat(MAX_BROWSER_REPORT_BYTES + 1),
      }),
    ).toEqual(err({ kind: "TooLarge" }));

    for (let count = 0; count < 20; count += 1) {
      expect(reporter.reportBrowserError(alice, { message: `err ${count}` })).toEqual(ok());
    }
    expect(reporter.reportBrowserError(alice, { message: "err 21" })).toEqual(
      err({ kind: "RateLimited" }),
    );
    expect(captured).toHaveLength(20);

    // After the 60-second window passes, reports are accepted again.
    nowMs += 61_000;
    expect(reporter.reportBrowserError(alice, { message: "err after window" })).toEqual(ok());
    expect(captured).toHaveLength(21);
  });
});
