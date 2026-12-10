// Tables owned by the diagnostics module (design doc 78, §8). No foreign key to players: a
// deleted player's occurrences may stay until they are pruned.
import { sql } from "drizzle-orm";
import {
  bigserial,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const errorGroups = pgTable(
  "error_groups",
  {
    fingerprint: text("fingerprint").primaryKey(),
    source: text("source").notNull(), // "server" | "worker" | "browser"
    title: text("title").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
    status: text("status").notNull(), // "open" | "resolved" | "ignored"
    /** The build a resolved group was resolved in. */
    statusBuild: text("status_build"),
    /** Why an ignored group is ignored. */
    statusReason: text("status_reason"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
    firstBuild: text("first_build").notNull(),
    lastBuild: text("last_build").notNull(),
  },
  (table) => [
    check("error_groups_source_check", sql`${table.source} in ('server', 'worker', 'browser')`),
    check("error_groups_status_check", sql`${table.status} in ('open', 'resolved', 'ignored')`),
    index("error_groups_last_seen_idx").on(table.lastSeenAt.desc()),
  ],
);

export const errorOccurrences = pgTable(
  "error_occurrences",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    fingerprint: text("fingerprint")
      .notNull()
      .references(() => errorGroups.fingerprint, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    requestId: text("request_id"),
    userId: text("user_id"),
    label: text("label").notNull(),
    path: text("path"),
    digest: text("digest"),
    build: text("build").notNull(),
    stack: text("stack"),
    /** The message, causes and Postgres fields (never Postgres's `detail`: it holds values). */
    details: jsonb("details").notNull(),
  },
  (table) => [
    index("error_occurrences_group_idx").on(table.fingerprint, table.occurredAt.desc()),
    index("error_occurrences_occurred_idx").on(table.occurredAt),
  ],
);

export const operationEvents = pgTable(
  "operation_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    requestId: text("request_id"),
    userId: text("user_id"),
    kind: text("kind").notNull(), // "page" | "action" | "tool" | "mcp" | "route" | "job"
    label: text("label").notNull(),
    outcome: text("outcome").notNull(), // "ok" | "failed" | "defect"
    errorKind: text("error_kind"),
    wallMs: real("wall_ms").notNull(),
    sqlCount: integer("sql_count").notNull(),
    build: text("build").notNull(),
  },
  (table) => [
    check(
      "operation_events_kind_check",
      sql`${table.kind} in ('page', 'action', 'tool', 'mcp', 'route', 'job')`,
    ),
    check("operation_events_outcome_check", sql`${table.outcome} in ('ok', 'failed', 'defect')`),
    index("operation_events_occurred_idx").on(table.occurredAt.desc()),
    index("operation_events_label_occurred_idx").on(table.label, table.occurredAt.desc()),
    index("operation_events_user_occurred_idx").on(table.userId, table.occurredAt.desc()),
  ],
);
