// Records operation outcomes in batches, off the request path (design doc 78, §5 & invariant 1).
import { ok, type Clock, type Logger, type UnitOfWork } from "@/shared/kernel";
import type { OperationKind, OperationOutcome } from "../domain/operation-outcome";
import type { DiagnosticsServices, OperationEventRecord } from "./ports";

export type OperationInput = Readonly<{
  requestId: string | null;
  userId: string | null;
  kind: OperationKind;
  label: string;
  outcome: OperationOutcome;
  wallMs: number;
  sqlCount: number;
}>;

export type OperationRecorderDependencies = Readonly<{
  unitOfWork: UnitOfWork<DiagnosticsServices>;
  clock: Clock;
  logger: Logger;
  build: string;
  flushEveryMs?: number;
  maxBatch?: number;
}>;

export type OperationRecorder = Readonly<{
  record(event: OperationInput): void;
  flush(): Promise<void>;
}>;

const MAX_QUEUED = 2_000;

/** Creates a write-behind operation recorder that batches outcomes off the request path. */
export function makeOperationRecorder(
  dependencies: OperationRecorderDependencies,
): OperationRecorder {
  const { unitOfWork, clock, logger, build } = dependencies;
  const flushEveryMs = dependencies.flushEveryMs ?? 2_000;
  const maxBatch = dependencies.maxBatch ?? 100;

  const queue: OperationEventRecord[] = [];
  let dropped = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushing: Promise<void> = Promise.resolve();

  function scheduleFlush() {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, flushEveryMs);
    timer.unref?.();
  }

  function record(event: OperationInput): void {
    try {
      if (queue.length >= MAX_QUEUED) {
        dropped += 1;
        return;
      }
      queue.push({
        occurredAt: clock.now(),
        requestId: event.requestId,
        userId: event.userId,
        kind: event.kind,
        label: event.label.slice(0, 200),
        outcome: event.outcome,
        wallMs: Math.max(0, Math.round(event.wallMs * 10) / 10),
        sqlCount: Math.max(0, Math.trunc(event.sqlCount)),
        build,
      });
      if (queue.length >= maxBatch) void flush();
      else scheduleFlush();
    } catch (error) {
      logger.warn("could not queue operation event", { error });
    }
  }

  async function flushQueued() {
    while (queue.length > 0) {
      const batch = queue.splice(0, maxBatch);
      try {
        await unitOfWork.run(async ({ operationEvents }) => {
          if (operationEvents !== undefined) await operationEvents.insertBatch(batch);
          return ok();
        });
      } catch (error) {
        logger.warn("could not store operation events", { events: batch.length, error });
      }
    }
    if (dropped > 0) {
      logger.warn("dropped operation events: the queue was full", { events: dropped });
      dropped = 0;
    }
  }

  function flush(): Promise<void> {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    flushing = flushing.then(flushQueued, flushQueued);
    return flushing;
  }

  return { record, flush };
}
