import { eq, sql } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import type { ErrorGroupRepository, ErrorOccurrence } from "../application/ports";
import { statusFromColumns, type ErrorStatus } from "../domain/error-status";
import { errorGroups, errorOccurrences } from "./schema";

/** A status as its three columns. */
function statusColumns(status: ErrorStatus) {
  switch (status.kind) {
    case "open":
      return { status: "open", statusBuild: null, statusReason: null };
    case "resolved":
      return { status: "resolved", statusBuild: status.inBuild, statusReason: null };
    case "ignored":
      return { status: "ignored", statusBuild: null, statusReason: status.reason };
  }
}

function occurrenceRow(occurrence: ErrorOccurrence) {
  const { captured, context } = occurrence;
  return {
    fingerprint: occurrence.fingerprint,
    occurredAt: occurrence.occurredAt,
    requestId: context.requestId,
    userId: context.userId,
    label: context.label,
    path: context.path,
    digest: captured.digest,
    build: occurrence.build,
    stack: captured.stack,
    details: {
      name: captured.name,
      message: captured.message,
      causes: captured.causes,
      postgres: captured.postgres,
    },
  };
}

export function drizzleErrorGroups(db: DbExecutor): ErrorGroupRepository {
  return {
    async statusForUpdate(fingerprint) {
      const [row] = await db
        .select({
          status: errorGroups.status,
          statusBuild: errorGroups.statusBuild,
          statusReason: errorGroups.statusReason,
        })
        .from(errorGroups)
        .where(eq(errorGroups.fingerprint, fingerprint))
        .for("update");
      return row === undefined ? null : { fingerprint, status: statusFromColumns(row) };
    },

    async createGroup(first, title) {
      // `statusForUpdate` locks nothing for a group that doesn't exist yet, so the app and the
      // worker can both get here for one new fingerprint. The second waits for the first's
      // transaction, inserts nothing, and adds its occurrence to the group instead.
      const created = await db
        .insert(errorGroups)
        .values({
          fingerprint: first.fingerprint,
          source: first.context.source,
          title: title.slice(0, 300),
          firstSeenAt: first.occurredAt,
          lastSeenAt: first.occurredAt,
          count: 1,
          status: "open",
          firstBuild: first.build,
          lastBuild: first.build,
        })
        .onConflictDoNothing()
        .returning({ fingerprint: errorGroups.fingerprint });
      if (created.length === 0) return false;
      await db.insert(errorOccurrences).values(occurrenceRow(first));
      return true;
    },

    async addOccurrence(occurrence, status) {
      await db
        .update(errorGroups)
        .set({
          count: sql`${errorGroups.count} + 1`,
          lastSeenAt: sql`greatest(${errorGroups.lastSeenAt}, ${occurrence.occurredAt})`,
          lastBuild: occurrence.build,
          ...statusColumns(status),
        })
        .where(eq(errorGroups.fingerprint, occurrence.fingerprint));
      await db.insert(errorOccurrences).values(occurrenceRow(occurrence));
    },

    async setStatus(fingerprint, status) {
      const updated = await db
        .update(errorGroups)
        .set({ ...statusColumns(status), statusChangedAt: sql`now()` })
        .where(eq(errorGroups.fingerprint, fingerprint))
        .returning({ fingerprint: errorGroups.fingerprint });
      return updated.length > 0;
    },

    async pruneOccurrences(before, keepLatest) {
      const deleted = await db.execute(sql`
        DELETE FROM ${errorOccurrences}
        WHERE ${errorOccurrences.occurredAt} < ${before}
          AND ${errorOccurrences.id} NOT IN (
            SELECT id FROM (
              SELECT id, row_number() OVER (
                PARTITION BY fingerprint ORDER BY occurred_at DESC, id DESC
              ) AS newest
              FROM ${errorOccurrences}
            ) AS ranked
            WHERE newest <= ${keepLatest}
          )
      `);
      return deleted.rowCount ?? 0;
    },
  };
}
