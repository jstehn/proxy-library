import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "@/shared/config";
import { createDatabase, makeDrizzleUnitOfWork } from "@/shared/db";
import { fixedClock, recordingLogger } from "@/shared/kernel/testing";
import { testAdminActor } from "@/modules/accounts/testing/actors";
import { makeErrorRecorder } from "../application/error-recorder";
import { makeManageErrors } from "../application/manage-errors";
import { makeOperationRecorder } from "../application/operation-recorder";
import type { ErrorContext } from "../application/ports";
import { errorGroupDetail, errorGroupList } from "../queries/error-groups";
import { outcomeSummary, playerTrail, recentStoredOperations } from "../queries/operations";
import { drizzleErrorGroups } from "./drizzle-error-groups";
import { drizzleOperationEvents } from "./drizzle-operation-events";
import { errorGroups, errorOccurrences } from "./schema";

// The app's pool, and the diagnostics' own one-connection pool, as in `buildCore`.
const app = createDatabase(loadConfig().databaseUrl);
const diagnostics = createDatabase(loadConfig().databaseUrl, { max: 1 });
afterAll(async () => {
  await Promise.all([app.close(), diagnostics.close()]);
});

const unitOfWork = makeDrizzleUnitOfWork(diagnostics.db, (transaction) => ({
  errorGroups: drizzleErrorGroups(transaction),
  operationEvents: drizzleOperationEvents(transaction),
}));
const CONTEXT: ErrorContext = {
  source: "server",
  label: "action:buySingle",
  requestId: "ab12cd34",
  userId: "alice",
  path: "/store/singles",
};
const admin = testAdminActor();

function recorderFor(build: string, at = "2026-12-02T10:00:00Z") {
  return makeErrorRecorder({ unitOfWork, clock: fixedClock(at), logger: recordingLogger(), build });
}

beforeEach(async () => {
  await app.db.execute(sql`truncate error_groups, operation_events cascade`);
});

describe("diagnostics tables", () => {
  it("keeps an occurrence when the request's transaction rolls back", async () => {
    const recorder = recorderFor("abc1234", new Date().toISOString());
    await expect(
      app.db.transaction(async (transaction) => {
        await transaction.execute(sql`select 1`);
        try {
          throw Object.assign(new Error('duplicate key "wallets_pkey"'), {
            code: "23505",
            constraint: "wallets_pkey",
          });
        } catch (error) {
          recorder.capture(error, CONTEXT);
          throw error;
        }
      }),
    ).rejects.toThrow("duplicate key");
    await recorder.flush();

    const [group] = await errorGroupList(app.db, admin, { status: "all", source: "all" });
    expect(group).toMatchObject({ title: "Error: duplicate key ?", count: 1, playersAffected: 1 });
    expect(group?.perDay).toHaveLength(14);
    expect(group?.perDay.at(-1)).toBe(1);
    const detail = await errorGroupDetail(app.db, admin, group!.fingerprint);
    expect(detail?.occurrences[0]).toMatchObject({
      label: "action:buySingle",
      postgres: { code: "23505", constraint: "wallets_pkey", table: null },
    });
  });

  it("counts repeats in one group and reopens a resolved group in a later build", async () => {
    const first = recorderFor("abc1234");
    first.capture(new Error("boom"), CONTEXT);
    first.capture(new Error("boom"), { ...CONTEXT, userId: "bob" });
    await first.flush();
    const [group] = await errorGroupList(app.db, admin, { status: "open", source: "all" });
    expect(group).toMatchObject({ count: 2, playersAffected: 2 });

    const manage = makeManageErrors({
      unitOfWork,
      clock: fixedClock("2026-12-02T11:00:00Z"),
      build: "abc1234",
    });
    expect(
      await manage.setErrorStatus(admin, {
        fingerprint: group!.fingerprint,
        change: { kind: "resolve" },
      }),
    ).toEqual({ ok: true, value: undefined });

    const later = recorderFor("def5678", "2026-12-03T10:00:00Z");
    later.capture(new Error("boom"), CONTEXT);
    await later.flush();
    const [reopened] = await errorGroupList(app.db, admin, { status: "all", source: "all" });
    expect(reopened).toMatchObject({ status: { kind: "open" }, count: 3, lastBuild: "def5678" });
  });

  it("prunes occurrences older than 30 days but keeps each group's newest 20", async () => {
    const old = recorderFor("abc1234", "2026-10-01T10:00:00Z");
    for (let index = 0; index < 25; index += 1) old.capture(new Error("old"), CONTEXT);
    await old.flush();
    const manage = makeManageErrors({
      unitOfWork,
      clock: fixedClock("2026-12-02T10:00:00Z"),
      build: "abc1234",
    });
    expect(await manage.pruneErrors()).toBe(5);
    const [remaining] = await app.db
      .select({ count: sql<number>`count(*)::int` })
      .from(errorOccurrences);
    expect(remaining?.count).toBe(20);
    // The group stays, with its full count.
    const [group] = await app.db
      .select({ count: errorGroups.count })
      .from(errorGroups)
      .where(eq(errorGroups.source, "server"));
    expect(group?.count).toBe(25);
  });

  it("records operation outcomes, summarizes them, builds a player trail, and prunes old rows", async () => {
    const nowIso = new Date().toISOString();
    const operations = makeOperationRecorder({
      unitOfWork,
      clock: fixedClock(nowIso),
      logger: recordingLogger(),
      build: "abc1234",
    });
    operations.record({
      requestId: "r1",
      userId: "alice",
      kind: "page",
      label: "page:/decks",
      outcome: { kind: "ok" },
      wallMs: 40,
      sqlCount: 4,
    });
    operations.record({
      requestId: "r2",
      userId: "alice",
      kind: "action",
      label: "action:buySingle",
      outcome: { kind: "failed", errorKind: "InsufficientFunds" },
      wallMs: 25,
      sqlCount: 3,
    });
    operations.record({
      requestId: "r3",
      userId: "alice",
      kind: "action",
      label: "action:buySingle",
      outcome: { kind: "defect" },
      wallMs: 90,
      sqlCount: 5,
    });
    await operations.flush();

    const oldOperations = makeOperationRecorder({
      unitOfWork,
      clock: fixedClock("2026-10-01T10:00:00Z"),
      logger: recordingLogger(),
      build: "old1234",
    });
    oldOperations.record({
      requestId: "r0",
      userId: "alice",
      kind: "page",
      label: "page:/store",
      outcome: { kind: "ok" },
      wallMs: 30,
      sqlCount: 2,
    });
    await oldOperations.flush();

    const summary = await outcomeSummary(app.db, admin, { sinceHours: 24, kind: "all" });
    expect(summary[0]).toMatchObject({
      kind: "action",
      label: "action:buySingle",
      calls: 2,
      failedCount: 1,
      defectCount: 1,
      errorKinds: [{ errorKind: "InsufficientFunds", count: 1 }],
    });

    const trail = await playerTrail(app.db, admin, { userId: "alice", limit: 20 });
    expect(trail.entries).toHaveLength(4);
    expect(trail.entries[0]?.occurredAt).toBeInstanceOf(Date);

    const manage = makeManageErrors({
      unitOfWork,
      clock: fixedClock(nowIso),
      build: "abc1234",
    });
    expect(await manage.pruneErrors()).toBe(1);

    const recent = await recentStoredOperations(app.db, admin, 10);
    expect(recent).toHaveLength(3);
    expect(recent[0]?.occurredAt).toBeInstanceOf(Date);
  });
});
