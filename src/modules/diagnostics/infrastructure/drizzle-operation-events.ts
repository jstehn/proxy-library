import { lt } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import type { OperationEventRepository } from "../application/ports";
import { operationEvents } from "./schema";

/** Drizzle repository for `operation_events` (design doc 78, §8). */
export function drizzleOperationEvents(db: DbExecutor): OperationEventRepository {
  return {
    async insertBatch(events) {
      if (events.length === 0) return;
      await db.insert(operationEvents).values(
        events.map((event) => ({
          occurredAt: event.occurredAt,
          requestId: event.requestId,
          userId: event.userId,
          kind: event.kind,
          label: event.label,
          outcome: event.outcome.kind,
          errorKind: event.outcome.kind === "failed" ? event.outcome.errorKind : null,
          wallMs: event.wallMs,
          sqlCount: event.sqlCount,
          build: event.build,
        })),
      );
    },

    async pruneBefore(before) {
      const deleted = await db
        .delete(operationEvents)
        .where(lt(operationEvents.occurredAt, before))
        .returning({ id: operationEvents.id });
      return deleted.length;
    },
  };
}
