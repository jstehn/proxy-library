import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedClock, inMemoryUnitOfWork, recordingLogger } from "@/shared/kernel/testing";
import { inMemoryErrorGroups } from "../testing/fakes";
import { makeErrorRecorder } from "./error-recorder";
import type { ErrorContext } from "./ports";

const CONTEXT: ErrorContext = {
  source: "server",
  label: "action:buySingle",
  requestId: "ab12cd34",
  userId: "alice",
  path: null,
};

function setup(build = "abc1234", options: { maxBatch?: number } = {}) {
  const errorGroups = inMemoryErrorGroups();
  const logger = recordingLogger();
  const recorder = makeErrorRecorder({
    unitOfWork: inMemoryUnitOfWork({ errorGroups }),
    clock: fixedClock("2026-12-02T10:00:00Z"),
    logger,
    build,
    ...options,
  });
  const linesSaying = (message: string) => logger.lines.filter((line) => line.message === message);
  return { errorGroups, logger, recorder, linesSaying };
}

afterEach(() => vi.useRealTimers());

describe("makeErrorRecorder", () => {
  it("queues without storing, then stores on flush", async () => {
    const { errorGroups, recorder } = setup();
    recorder.capture(new RangeError("ledger entry 41 must be positive"), CONTEXT);
    expect(errorGroups.occurrences).toHaveLength(0);
    await recorder.flush();
    expect(errorGroups.occurrences).toHaveLength(1);
    expect([...errorGroups.groups.values()][0]?.title).toBe(
      "RangeError: ledger entry # must be positive",
    );
  });

  it("flushes on its own after the interval", async () => {
    vi.useFakeTimers();
    const { errorGroups, recorder } = setup();
    recorder.capture(new Error("later"), CONTEXT);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(errorGroups.occurrences).toHaveLength(1);
  });

  it("flushes at once when a batch fills up", async () => {
    const { errorGroups, recorder } = setup("abc1234", { maxBatch: 2 });
    recorder.capture(new Error("one"), CONTEXT);
    recorder.capture(new Error("two"), CONTEXT);
    await recorder.flush();
    expect(errorGroups.occurrences).toHaveLength(2);
  });

  it("captures the same error object once, wherever it is caught", async () => {
    const { errorGroups, recorder } = setup();
    const error = new Error("twice");
    recorder.capture(error, CONTEXT);
    recorder.capture(error, { ...CONTEXT, label: "page:/store" });
    await recorder.flush();
    expect(errorGroups.occurrences).toHaveLength(1);
  });

  it("writes one `new error group` line however often the error happens", async () => {
    const { errorGroups, recorder, linesSaying } = setup();
    for (let index = 0; index < 500; index += 1) {
      recorder.capture(new Error(`deck ${index} failed`), CONTEXT);
    }
    await recorder.flush();
    expect(errorGroups.groups.size).toBe(1);
    expect(errorGroups.occurrences).toHaveLength(500);
    expect(linesSaying("new error group")).toHaveLength(1);
    expect(linesSaying("new error group")[0]?.fields).toMatchObject({
      label: "action:buySingle",
      build: "abc1234",
    });
  });

  it("writes `came back` once when a resolved group happens in a later build", async () => {
    const first = setup("abc1234");
    first.recorder.capture(new Error("boom"), CONTEXT);
    await first.recorder.flush();
    const [fingerprint] = [...first.errorGroups.groups.keys()];
    if (fingerprint === undefined) throw new Error("no group");
    await first.errorGroups.setStatus(fingerprint, { kind: "resolved", inBuild: "abc1234" });

    first.recorder.capture(new Error("boom"), CONTEXT);
    await first.recorder.flush();
    expect(first.linesSaying("error group came back")).toHaveLength(0);

    // The next deploy, same tables.
    const later = makeErrorRecorder({
      unitOfWork: inMemoryUnitOfWork({ errorGroups: first.errorGroups }),
      clock: fixedClock("2026-12-03T10:00:00Z"),
      logger: first.logger,
      build: "def5678",
    });
    later.capture(new Error("boom"), CONTEXT);
    later.capture(new Error("boom"), CONTEXT);
    await later.flush();
    expect(first.linesSaying("error group came back")).toHaveLength(1);
    expect(first.errorGroups.groups.get(fingerprint)?.status).toEqual({ kind: "open" });
  });

  it("counts an occurrence in a group another process created a moment earlier", async () => {
    const app = setup();
    const worker = makeErrorRecorder({
      unitOfWork: inMemoryUnitOfWork({ errorGroups: app.errorGroups }),
      clock: fixedClock("2026-12-02T10:00:00Z"),
      logger: recordingLogger(),
      build: "abc1234",
    });
    // One bug, thrown in both processes (same stack, so the same fingerprint). The app looked
    // first and saw no group; then the worker created it before the app's insert.
    const thrown = new Error("boom");
    const statusForUpdate = app.errorGroups.statusForUpdate.bind(app.errorGroups);
    let looks = 0;
    app.errorGroups.statusForUpdate = async (fingerprint) => {
      looks += 1;
      if (looks === 1) {
        worker.capture(thrown, CONTEXT);
        await worker.flush();
        return null;
      }
      return statusForUpdate(fingerprint);
    };
    app.recorder.capture(thrown, CONTEXT);
    await app.recorder.flush();
    expect([...app.errorGroups.groups.values()][0]?.count).toBe(2);
    expect(app.errorGroups.occurrences).toHaveLength(2);
    expect(app.linesSaying("new error group")).toHaveLength(0);
  });

  it("logs and drops a batch the database refuses, without throwing", async () => {
    const { errorGroups, recorder, linesSaying } = setup();
    errorGroups.createGroup = async () => {
      throw new Error("database is down");
    };
    recorder.capture(new Error("lost"), CONTEXT);
    await expect(recorder.flush()).resolves.toBeUndefined();
    expect(linesSaying("could not store captured errors")).toHaveLength(1);
  });
});
