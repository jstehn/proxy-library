// Captures thrown errors and stores them in batches, off the request path (design doc 78,
// invariants 1–3 and 10).
//
// `capture` only queues: it never waits for the database and never throws, so recording an error
// can't slow down or break the request it happened in. A timer flushes the queue every couple of
// seconds (sooner when it fills up), in a transaction of its own on the diagnostics connection,
// so an error inside a transaction that rolls back is still stored (invariant 2).
import { ok, type Clock, type Logger, type UnitOfWork } from "@/shared/kernel";
import { describeThrown, titleOf } from "../domain/captured-error";
import { statusAfterOccurrence } from "../domain/error-status";
import { fingerprintOf } from "../domain/fingerprint";
import type { DiagnosticsServices, ErrorContext, ErrorOccurrence } from "./ports";

export type ErrorRecorderDependencies = Readonly<{
  /** Runs on the diagnostics connection, never the request's (invariant 2). */
  unitOfWork: UnitOfWork<DiagnosticsServices>;
  clock: Clock;
  logger: Logger;
  /** The deployed commit (`dev` locally): how a fix and a regression are told apart. */
  build: string;
  flushEveryMs?: number;
  maxBatch?: number;
}>;

export type ErrorRecorder = Readonly<{
  /** Queue an error to be stored. Returns at once; safe to call with anything thrown. */
  capture(thrown: unknown, context: ErrorContext): void;
  /** Store everything queued now (tests, and before the process exits). */
  flush(): Promise<void>;
}>;

// The queue drops what it can't hold rather than grow without bound while the database is down.
const MAX_QUEUED = 1_000;

export function makeErrorRecorder(dependencies: ErrorRecorderDependencies): ErrorRecorder {
  const { unitOfWork, clock, logger, build } = dependencies;
  const flushEveryMs = dependencies.flushEveryMs ?? 2_000;
  const maxBatch = dependencies.maxBatch ?? 100;

  const queue: ErrorOccurrence[] = [];
  // An error is captured once, wherever it is caught first (invariant 3): an action's wrapper and
  // Next's `onRequestError` may both see the same object.
  const alreadyCaptured = new WeakSet<object>();
  let dropped = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushing: Promise<void> = Promise.resolve();

  function scheduleFlush() {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, flushEveryMs);
    // A pending flush mustn't keep a finished worker command alive.
    timer.unref?.();
  }

  function capture(thrown: unknown, context: ErrorContext): void {
    try {
      if (typeof thrown === "object" && thrown !== null) {
        if (alreadyCaptured.has(thrown)) return;
        alreadyCaptured.add(thrown);
      }
      if (queue.length >= MAX_QUEUED) {
        dropped += 1;
        return;
      }
      const captured = describeThrown(thrown, context.source);
      queue.push({
        fingerprint: fingerprintOf(captured, context.label),
        occurredAt: clock.now(),
        captured,
        context,
        build,
      });
      if (queue.length >= maxBatch) void flush();
      else scheduleFlush();
    } catch (error) {
      logger.warn("could not capture an error", { error });
    }
  }

  async function store(batch: readonly ErrorOccurrence[]) {
    await unitOfWork.run(async ({ errorGroups }) => {
      for (const occurrence of batch) {
        const fields = {
          fingerprint: occurrence.fingerprint,
          source: occurrence.context.source,
          title: titleOf(occurrence.captured),
          label: occurrence.context.label,
          build: occurrence.build,
        };
        let existing = await errorGroups.statusForUpdate(occurrence.fingerprint);
        if (existing === null) {
          if (await errorGroups.createGroup(occurrence, fields.title)) {
            // One line per group, ever, for Grafana's "new error" rule (invariant 10).
            logger.error("new error group", fields);
            continue;
          }
          // The other process created it a moment ago: count this occurrence in it.
          existing = await errorGroups.statusForUpdate(occurrence.fingerprint);
          if (existing === null) continue;
        }
        const effect = statusAfterOccurrence(existing.status, occurrence.build);
        await errorGroups.addOccurrence(occurrence, effect.status);
        if (effect.cameBack && existing.status.kind === "resolved") {
          logger.error("error group came back", {
            ...fields,
            resolvedInBuild: existing.status.inBuild,
          });
        }
      }
      return ok();
    });
  }

  async function flushQueued() {
    while (queue.length > 0) {
      const batch = queue.splice(0, maxBatch);
      try {
        await store(batch);
      } catch (error) {
        // Diagnostics failing must not become an error to capture (invariant 1): log and drop.
        logger.warn("could not store captured errors", { errors: batch.length, error });
      }
    }
    if (dropped > 0) {
      logger.warn("dropped captured errors: the queue was full", { errors: dropped });
      dropped = 0;
    }
  }

  /** One flush at a time: a second call waits for the first, then stores what's left. */
  function flush(): Promise<void> {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    flushing = flushing.then(flushQueued);
    return flushing;
  }

  return { capture, flush };
}
