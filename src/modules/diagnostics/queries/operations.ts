// Read models for operation outcomes, player trail, and stored performance history (doc 78, §9).
import { sql } from "drizzle-orm";
import type { AdminActor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import type { OperationKind } from "../domain/operation-outcome";

type OutcomeSummaryFilter = Readonly<{
  sinceHours: number;
  kind: OperationKind | "all";
}>;

type ErrorKindCount = Readonly<{
  errorKind: string;
  count: number;
}>;

type OutcomeSummaryRow = Readonly<{
  kind: OperationKind;
  label: string;
  calls: number;
  okCount: number;
  failedCount: number;
  defectCount: number;
  errorKinds: readonly ErrorKindCount[];
  p50Ms: number;
  p95Ms: number;
  previousDefects: number;
  previousFailed: number;
}>;

type TrailEntry = Readonly<{
  id: number;
  occurredAt: Date;
  requestId: string | null;
  kind: OperationKind;
  label: string;
  outcome: "ok" | "failed" | "defect";
  errorKind: string | null;
  wallMs: number;
  sqlCount: number;
  build: string;
}>;

type PlayerTrail = Readonly<{
  userId: string;
  playerName: string | null;
  username: string | null;
  entries: readonly TrailEntry[];
}>;

type StoredOperationRow = Readonly<{
  id: number;
  occurredAt: Date;
  userId: string | null;
  kind: OperationKind;
  label: string;
  outcome: "ok" | "failed" | "defect";
  errorKind: string | null;
  wallMs: number;
  sqlCount: number;
  build: string;
}>;

/**
 * Per-operation outcomes over the last `sinceHours`, compared against the preceding equal window.
 * Sorted by most unusual first: defects, then biggest jump in expected failures, then volume.
 */
export async function outcomeSummary(
  db: DbExecutor,
  _admin: AdminActor,
  filter: OutcomeSummaryFilter,
): Promise<OutcomeSummaryRow[]> {
  const hours = Math.max(1, Math.min(24 * 30, Math.trunc(filter.sinceHours)));
  const kindFilter = filter.kind === "all" ? sql`true` : sql`kind = ${filter.kind}`;

  const [currentRows, previousRows, errorKindRows] = await Promise.all([
    db.execute<{
      kind: OperationKind;
      label: string;
      calls: number;
      ok_count: number;
      failed_count: number;
      defect_count: number;
      p50_ms: number;
      p95_ms: number;
    }>(sql`
      select kind,
             label,
             count(*)::int as calls,
             count(*) filter (where outcome = 'ok')::int as ok_count,
             count(*) filter (where outcome = 'failed')::int as failed_count,
             count(*) filter (where outcome = 'defect')::int as defect_count,
             coalesce(percentile_cont(0.5) within group (order by wall_ms), 0)::float8 as p50_ms,
             coalesce(percentile_cont(0.95) within group (order by wall_ms), 0)::float8 as p95_ms
        from operation_events
       where occurred_at >= now() - make_interval(hours => ${hours})
         and ${kindFilter}
       group by kind, label
    `),
    db.execute<{
      kind: OperationKind;
      label: string;
      failed_count: number;
      defect_count: number;
    }>(sql`
      select kind,
             label,
             count(*) filter (where outcome = 'failed')::int as failed_count,
             count(*) filter (where outcome = 'defect')::int as defect_count
        from operation_events
       where occurred_at >= now() - make_interval(hours => ${hours * 2})
         and occurred_at < now() - make_interval(hours => ${hours})
         and ${kindFilter}
       group by kind, label
    `),
    db.execute<{
      kind: OperationKind;
      label: string;
      error_kind: string;
      count: number;
    }>(sql`
      select kind,
             label,
             error_kind,
             count(*)::int as count
        from operation_events
       where occurred_at >= now() - make_interval(hours => ${hours})
         and outcome = 'failed'
         and error_kind is not null
         and ${kindFilter}
       group by kind, label, error_kind
       order by count desc, error_kind asc
    `),
  ]);

  const previousByKey = new Map<string, { failed: number; defects: number }>();
  for (const row of previousRows.rows) {
    previousByKey.set(`${row.kind}\0${row.label}`, {
      failed: row.failed_count,
      defects: row.defect_count,
    });
  }

  const kindsByKey = new Map<string, ErrorKindCount[]>();
  for (const row of errorKindRows.rows) {
    const key = `${row.kind}\0${row.label}`;
    const list = kindsByKey.get(key) ?? [];
    list.push({ errorKind: row.error_kind, count: row.count });
    kindsByKey.set(key, list);
  }

  return currentRows.rows
    .map((row) => {
      const key = `${row.kind}\0${row.label}`;
      const previous = previousByKey.get(key);
      return {
        kind: row.kind,
        label: row.label,
        calls: row.calls,
        okCount: row.ok_count,
        failedCount: row.failed_count,
        defectCount: row.defect_count,
        errorKinds: kindsByKey.get(key) ?? [],
        p50Ms: Math.round(row.p50_ms * 10) / 10,
        p95Ms: Math.round(row.p95_ms * 10) / 10,
        previousDefects: previous?.defects ?? 0,
        previousFailed: previous?.failed ?? 0,
      };
    })
    .sort((left, right) => {
      if (right.defectCount !== left.defectCount) return right.defectCount - left.defectCount;
      const leftJump = left.failedCount - left.previousFailed;
      const rightJump = right.failedCount - right.previousFailed;
      if (rightJump !== leftJump) return rightJump - leftJump;
      if (right.failedCount !== left.failedCount) return right.failedCount - left.failedCount;
      return right.calls - left.calls;
    });
}

type PlayerTrailFilter = Readonly<{
  userId: string;
  before?: Date;
  limit?: number;
}>;

/** A player's recent operations up to `before` (the 20 before a crash, or their latest 20). */
export async function playerTrail(
  db: DbExecutor,
  _admin: AdminActor,
  filter: PlayerTrailFilter,
): Promise<PlayerTrail> {
  const limit = Math.max(1, Math.min(100, Math.trunc(filter.limit ?? 20)));
  const beforeClause =
    filter.before === undefined ? sql`true` : sql`occurred_at <= ${filter.before}`;

  const [playerRows, eventRows] = await Promise.all([
    db.execute<{ name: string | null; username: string | null }>(sql`
      select name, username from auth_users where id = ${filter.userId} limit 1
    `),
    db.execute<{
      id: number;
      occurred_at: Date;
      request_id: string | null;
      kind: OperationKind;
      label: string;
      outcome: "ok" | "failed" | "defect";
      error_kind: string | null;
      wall_ms: number;
      sql_count: number;
      build: string;
    }>(sql`
      select id, occurred_at, request_id, kind, label, outcome, error_kind, wall_ms, sql_count, build
        from operation_events
       where user_id = ${filter.userId}
         and ${beforeClause}
       order by occurred_at desc, id desc
       limit ${limit}
    `),
  ]);

  const player = playerRows.rows[0];
  return {
    userId: filter.userId,
    playerName: player?.name ?? null,
    username: player?.username ?? null,
    entries: eventRows.rows.map((row) => ({
      id: Number(row.id),
      occurredAt: row.occurred_at,
      requestId: row.request_id,
      kind: row.kind,
      label: row.label,
      outcome: row.outcome,
      errorKind: row.error_kind,
      wallMs: Number(row.wall_ms),
      sqlCount: row.sql_count,
      build: row.build,
    })),
  };
}

/** Newest stored operations across all players, surviving app restarts (doc 78, §8–9). */
export async function recentStoredOperations(
  db: DbExecutor,
  _admin: AdminActor,
  limit = 100,
): Promise<StoredOperationRow[]> {
  const capped = Math.max(1, Math.min(200, Math.trunc(limit)));
  const rows = await db.execute<{
    id: number;
    occurred_at: Date;
    user_id: string | null;
    kind: OperationKind;
    label: string;
    outcome: "ok" | "failed" | "defect";
    error_kind: string | null;
    wall_ms: number;
    sql_count: number;
    build: string;
  }>(sql`
    select id, occurred_at, user_id, kind, label, outcome, error_kind, wall_ms, sql_count, build
      from operation_events
     order by occurred_at desc, id desc
     limit ${capped}
  `);
  return rows.rows.map((row) => ({
    id: Number(row.id),
    occurredAt: row.occurred_at,
    userId: row.user_id,
    kind: row.kind,
    label: row.label,
    outcome: row.outcome,
    errorKind: row.error_kind,
    wallMs: Number(row.wall_ms),
    sqlCount: row.sql_count,
    build: row.build,
  }));
}
