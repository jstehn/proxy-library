import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import type { SyncKind, SyncRunRepository } from "../application/ports";
import { isSyncRunStale, parseSyncHeartbeat } from "../domain/rules";
import { syncRuns } from "./schema";

// An arbitrary fixed number naming the "one sync at a time" lock (design doc 04, rule 6).
const SYNC_LOCK_ID = 42_004;

/** Drizzle-backed sync job queue with heartbeat and stale-run recovery. */
export function drizzleSyncRunRepository(db: DbExecutor): SyncRunRepository {
  return {
    async queue(run) {
      await db.insert(syncRuns).values({
        kind: run.kind,
        status: "queued",
        requestedBy: run.requestedBy,
        requestedAt: run.requestedAt,
      });
    },

    async hasPending() {
      const [row] = await db
        .select({ total: count() })
        .from(syncRuns)
        .where(inArray(syncRuns.status, ["queued", "running"]));
      return row.total > 0;
    },

    async claimNext(now, options) {
      await db.execute(sql`select pg_advisory_xact_lock(${SYNC_LOCK_ID})`);
      const runningRows = await db
        .select({
          id: syncRuns.id,
          startedAt: syncRuns.startedAt,
          requestedAt: syncRuns.requestedAt,
          summary: syncRuns.summary,
        })
        .from(syncRuns)
        .where(eq(syncRuns.status, "running"));

      if (runningRows.length > 0) {
        if (options?.staleBefore === undefined) return null;
        const staleAfterMs = now.getTime() - options.staleBefore.getTime();
        const staleIds: number[] = [];
        for (const row of runningRows) {
          const lastActivityAt =
            parseSyncHeartbeat(row.summary) ?? row.startedAt ?? row.requestedAt;
          if (isSyncRunStale({ lastActivityAt, now, staleAfterMs })) {
            staleIds.push(row.id);
          }
        }
        if (staleIds.length > 0) {
          await db
            .update(syncRuns)
            .set({
              status: "failed",
              summary: null,
              error: "timed out (no heartbeat from worker)",
              finishedAt: now,
            })
            .where(inArray(syncRuns.id, staleIds));
        }
        // A fresh running row is still active: never race it.
        if (runningRows.length > staleIds.length) return null;
      }

      const [next] = await db
        .select({ id: syncRuns.id, kind: syncRuns.kind })
        .from(syncRuns)
        .where(eq(syncRuns.status, "queued"))
        .orderBy(syncRuns.requestedAt)
        .limit(1);
      if (next === undefined) return null;

      await db
        .update(syncRuns)
        .set({
          status: "running",
          startedAt: now,
          summary: { heartbeatAt: now.toISOString() },
        })
        .where(eq(syncRuns.id, next.id));
      return { id: next.id, kind: next.kind as SyncKind };
    },

    async heartbeat(id, now) {
      await db
        .update(syncRuns)
        .set({ summary: { heartbeatAt: now.toISOString() } })
        .where(and(eq(syncRuns.id, id), eq(syncRuns.status, "running")));
    },

    async finish(id, result) {
      await db
        .update(syncRuns)
        .set({
          status: result.status,
          summary: result.summary,
          error: result.error,
          finishedAt: result.finishedAt,
        })
        .where(eq(syncRuns.id, id));
    },

    async failInterrupted(now) {
      const updated = await db
        .update(syncRuns)
        .set({
          status: "failed",
          summary: null,
          error: "interrupted (the worker stopped mid-run)",
          finishedAt: now,
        })
        .where(eq(syncRuns.status, "running"))
        .returning({ id: syncRuns.id });
      return updated.length;
    },

    async lastStartedAt() {
      const [row] = await db
        .select({ startedAt: syncRuns.startedAt })
        .from(syncRuns)
        .where(and(sql`${syncRuns.startedAt} is not null`))
        .orderBy(desc(syncRuns.startedAt))
        .limit(1);
      return row?.startedAt ?? null;
    },
  };
}
