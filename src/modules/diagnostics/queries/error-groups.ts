// Admin → Diagnostics → Errors (design doc 78, §9). Kind A reads: the `AdminActor` parameter is
// the access rule, so only an admin's page can call them.
import { and, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import type { AdminActor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import type { ErrorCause, ErrorSource, PostgresDetails } from "../domain/captured-error";
import { statusFromColumns, type ErrorStatus, type ErrorStatusKind } from "../domain/error-status";
import { Fingerprint } from "../domain/fingerprint";
import { errorGroups, errorOccurrences } from "../infrastructure/schema";

const SPARKLINE_DAYS = 14;

export type ErrorGroupFilter = Readonly<{
  status: ErrorStatusKind | "all";
  source: ErrorSource | "all";
  /** Only groups first seen in this build ("new since the last deploy"). */
  firstBuild?: string;
}>;

export type ErrorGroupRow = Readonly<{
  fingerprint: Fingerprint;
  source: ErrorSource;
  title: string;
  status: ErrorStatus;
  count: number;
  playersAffected: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  firstBuild: string;
  lastBuild: string;
  /** Occurrences per day, oldest first, over the last 14 days. */
  perDay: readonly number[];
}>;

const groupColumns = {
  fingerprint: errorGroups.fingerprint,
  source: errorGroups.source,
  title: errorGroups.title,
  status: errorGroups.status,
  statusBuild: errorGroups.statusBuild,
  statusReason: errorGroups.statusReason,
  count: errorGroups.count,
  firstSeenAt: errorGroups.firstSeenAt,
  lastSeenAt: errorGroups.lastSeenAt,
  firstBuild: errorGroups.firstBuild,
  lastBuild: errorGroups.lastBuild,
  playersAffected: sql<number>`(
    SELECT count(DISTINCT ${errorOccurrences.userId})::int FROM ${errorOccurrences}
    WHERE ${errorOccurrences.fingerprint} = ${errorGroups.fingerprint}
  )`,
  // One number per day, today last; days with nothing are 0.
  perDay: sql<number[]>`(
    SELECT array_agg(coalesce(daily.count, 0) ORDER BY day.day)
    FROM generate_series(
      (now() at time zone 'utc')::date - ${SPARKLINE_DAYS - 1}::int,
      (now() at time zone 'utc')::date,
      interval '1 day'
    ) AS day(day)
    LEFT JOIN (
      SELECT (${errorOccurrences.occurredAt} at time zone 'utc')::date AS day, count(*)::int AS count
      FROM ${errorOccurrences}
      WHERE ${errorOccurrences.fingerprint} = ${errorGroups.fingerprint}
      GROUP BY 1
    ) AS daily ON daily.day = day.day::date
  )`,
};

type GroupRow = {
  fingerprint: string;
  source: string;
  title: string;
  status: string;
  statusBuild: string | null;
  statusReason: string | null;
  count: number;
  playersAffected: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  firstBuild: string;
  lastBuild: string;
  perDay: number[] | null;
};

function toGroup(row: GroupRow): ErrorGroupRow {
  return {
    fingerprint: Fingerprint.of(row.fingerprint),
    source: row.source as ErrorSource,
    title: row.title,
    status: statusFromColumns(row),
    count: row.count,
    playersAffected: row.playersAffected,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    firstBuild: row.firstBuild,
    lastBuild: row.lastBuild,
    perDay: row.perDay ?? [],
  };
}

/** Error groups for the list: open ones first, then by when they last happened. */
export async function errorGroupList(
  db: DbExecutor,
  _admin: AdminActor,
  filter: ErrorGroupFilter,
): Promise<ErrorGroupRow[]> {
  const conditions: SQL[] = [];
  if (filter.status !== "all") conditions.push(eq(errorGroups.status, filter.status));
  if (filter.source !== "all") conditions.push(eq(errorGroups.source, filter.source));
  if (filter.firstBuild !== undefined)
    conditions.push(eq(errorGroups.firstBuild, filter.firstBuild));
  const rows = await db
    .select(groupColumns)
    .from(errorGroups)
    .where(and(...conditions))
    .orderBy(sql`${errorGroups.status} = 'open' DESC`, desc(errorGroups.lastSeenAt))
    .limit(200);
  return rows.map(toGroup);
}

export type ErrorOccurrenceRow = Readonly<{
  id: number;
  occurredAt: Date;
  label: string;
  path: string | null;
  digest: string | null;
  requestId: string | null;
  userId: string | null;
  build: string;
  stack: string | null;
  causes: readonly ErrorCause[];
  postgres: PostgresDetails | null;
}>;

export type ErrorGroupDetail = Readonly<{
  group: ErrorGroupRow;
  /** The newest 20, newest first. */
  occurrences: readonly ErrorOccurrenceRow[];
}>;

type StoredDetails = { causes?: ErrorCause[]; postgres?: PostgresDetails | null };

/** One group with its newest occurrences and their stacks; null when there is no such group. */
export async function errorGroupDetail(
  db: DbExecutor,
  _admin: AdminActor,
  fingerprint: Fingerprint,
): Promise<ErrorGroupDetail | null> {
  const [row] = await db
    .select(groupColumns)
    .from(errorGroups)
    .where(eq(errorGroups.fingerprint, fingerprint));
  if (row === undefined) return null;
  const occurrences = await db
    .select()
    .from(errorOccurrences)
    .where(eq(errorOccurrences.fingerprint, fingerprint))
    .orderBy(desc(errorOccurrences.occurredAt), desc(errorOccurrences.id))
    .limit(20);
  return {
    group: toGroup(row),
    occurrences: occurrences.map((occurrence) => {
      const details = occurrence.details as StoredDetails;
      return {
        id: occurrence.id,
        occurredAt: occurrence.occurredAt,
        label: occurrence.label,
        path: occurrence.path,
        digest: occurrence.digest,
        requestId: occurrence.requestId,
        userId: occurrence.userId,
        build: occurrence.build,
        stack: occurrence.stack,
        causes: details.causes ?? [],
        postgres: details.postgres ?? null,
      };
    }),
  };
}

/** How many groups were first seen since `since` (the "new" count on the admin menu). */
export async function newErrorGroupCount(
  db: DbExecutor,
  _admin: AdminActor,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(errorGroups)
    .where(and(gte(errorGroups.firstSeenAt, since), eq(errorGroups.status, "open")));
  return row?.count ?? 0;
}
