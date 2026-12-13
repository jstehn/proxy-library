import { describe, expect, it, vi } from "vitest";
import { manualClock, inMemoryUnitOfWork } from "@/shared/kernel/testing";
import type { Logger } from "@/shared/kernel";
import { parseSyncHeartbeat, SYNC_RUN_STALE_MS } from "../domain/rules";
import { makeSync } from "./sync";
import type {
  ArtworkRepository,
  ArtworkStore,
  CardsDependencies,
  CardsServices,
  CatalogRepository,
  ImageFetcher,
  ImageStore,
  MtgjsonGateway,
  ScryfallGateway,
  SyncKind,
  SyncRunRepository,
  WpnGateway,
} from "./ports";

type StoredSyncRun = {
  id: number;
  kind: SyncKind;
  status: "queued" | "running" | "succeeded" | "failed";
  requestedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  summary: unknown;
  error: string | null;
};

/** In-memory SyncRunRepository mirroring drizzleSyncRunRepository's heartbeat & staleness rules. */
function inMemorySyncRunRepository() {
  const rows: StoredSyncRun[] = [];
  let nextId = 1;
  const heartbeats: Array<{ id: number; at: Date }> = [];
  let failHeartbeats = false;

  const repository: SyncRunRepository = {
    async queue(run) {
      rows.push({
        id: nextId++,
        kind: run.kind,
        status: "queued",
        requestedAt: run.requestedAt,
        startedAt: null,
        finishedAt: null,
        summary: null,
        error: null,
      });
    },
    async hasPending() {
      return rows.some((row) => row.status === "queued" || row.status === "running");
    },
    async claimNext(now, options) {
      const running = rows.filter((row) => row.status === "running");
      if (running.length > 0) {
        if (options?.staleBefore === undefined) return null;
        const staleBeforeMs = options.staleBefore.getTime();
        let activeRemaining = 0;
        for (const row of running) {
          const lastActivityAt =
            parseSyncHeartbeat(row.summary) ?? row.startedAt ?? row.requestedAt;
          if (lastActivityAt.getTime() <= staleBeforeMs) {
            row.status = "failed";
            row.summary = null;
            row.error = "timed out (no heartbeat from worker)";
            row.finishedAt = now;
          } else {
            activeRemaining += 1;
          }
        }
        if (activeRemaining > 0) return null;
      }

      const next = rows
        .filter((row) => row.status === "queued")
        .sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime())[0];
      if (next === undefined) return null;

      next.status = "running";
      next.startedAt = now;
      next.summary = { heartbeatAt: now.toISOString() };
      return { id: next.id, kind: next.kind };
    },
    async heartbeat(id, now) {
      if (failHeartbeats) throw new Error("transient heartbeat error");
      heartbeats.push({ id, at: now });
      const row = rows.find((item) => item.id === id && item.status === "running");
      if (row !== undefined) row.summary = { heartbeatAt: now.toISOString() };
    },
    async finish(id, result) {
      const row = rows.find((item) => item.id === id);
      if (row === undefined) return;
      row.status = result.status;
      row.summary = result.summary;
      row.error = result.error;
      row.finishedAt = result.finishedAt;
    },
    async failInterrupted(now) {
      let count = 0;
      for (const row of rows) {
        if (row.status === "running") {
          row.status = "failed";
          row.summary = null;
          row.error = "interrupted (the worker stopped mid-run)";
          row.finishedAt = now;
          count += 1;
        }
      }
      return count;
    },
    async lastStartedAt() {
      const started = rows
        .map((row) => row.startedAt)
        .filter((date): date is Date => date !== null)
        .sort((a, b) => b.getTime() - a.getTime());
      return started[0] ?? null;
    },
  };

  return {
    repository,
    rows,
    heartbeats,
    setFailHeartbeats(value: boolean) {
      failHeartbeats = value;
    },
  };
}

function makeSilentLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    with: () => logger,
  };
  return logger;
}

function setupSync(options?: {
  clock?: ReturnType<typeof manualClock>;
  syncStaleAfterMs?: number;
  syncHeartbeatIntervalMs?: number;
  onLatestBulkFile?: () => Promise<{ path: string; updatedAt: Date; downloaded: boolean }>;
}) {
  const clock = options?.clock ?? manualClock("2026-12-10T04:00:00Z");
  const syncRunsStore = inMemorySyncRunRepository();
  const logger = makeSilentLogger();

  const catalog: Partial<CatalogRepository> = {
    setStates: async () => [],
    saveSetList: async () => {},
    setEnabled: async () => {},
    printingsForPricing: async () => new Map(),
    savePriceSnapshots: async () => {},
    saveCardExtras: async () => {},
    markStandard: async () => {},
    replaceTokens: async () => {},
  };
  const artwork: Partial<ArtworkRepository> = {
    imagesToDownload: async () => [],
  };
  const services = {
    catalog: catalog as CatalogRepository,
    syncRuns: syncRunsStore.repository,
    artwork: artwork as ArtworkRepository,
  } as unknown as CardsServices;

  const mtgjson: MtgjsonGateway = {
    metaVersion: async () => "5.2.2",
    setList: async () => [],
    setFile: async () => {
      throw new Error("not expected");
    },
  };
  const scryfall: ScryfallGateway = {
    latestBulkFile:
      options?.onLatestBulkFile ??
      (async () => ({
        path: "/tmp/bulk.jsonl.gz",
        updatedAt: new Date("2026-12-10T03:00:00Z"),
        downloaded: false,
      })),
    readBulkFile: async function* () {
      // empty bulk file
    },
  };

  const dependencies: CardsDependencies = {
    unitOfWork: inMemoryUnitOfWork(services),
    extraPricedPrintings: { printingIds: async () => [] },
    mtgjson,
    scryfall,
    images: {} as ImageStore,
    imageFetcher: {} as ImageFetcher,
    wpn: {} as WpnGateway,
    artworkFiles: {} as ArtworkStore,
    clock,
    logger,
    syncTime: { hour: 4, minute: 0 },
    syncHeartbeatIntervalMs: options?.syncHeartbeatIntervalMs ?? 0,
    syncStaleAfterMs: options?.syncStaleAfterMs,
  };

  return {
    sync: makeSync(dependencies),
    syncRunsStore,
    clock,
    logger,
  };
}

describe("makeSync.runNextQueuedSync heartbeat and staleness", () => {
  it("records heartbeats during a sync run and finishes with the real summary", async () => {
    const clock = manualClock("2026-12-10T04:00:00Z");
    const { sync, syncRunsStore } = setupSync({
      clock,
      onLatestBulkFile: async () => {
        clock.advanceBy(2 * 60_000);
        return {
          path: "/tmp/bulk.jsonl.gz",
          updatedAt: new Date("2026-12-10T03:00:00Z"),
          downloaded: false,
        };
      },
    });

    await sync.queueSync("prices");
    const result = await sync.runNextQueuedSync();

    expect(result?.status).toBe("succeeded");
    expect(syncRunsStore.heartbeats.length).toBeGreaterThanOrEqual(2);
    expect(syncRunsStore.heartbeats[0]?.at).toEqual(new Date("2026-12-10T04:02:00Z"));
    expect(syncRunsStore.rows[0]?.status).toBe("succeeded");
    expect(syncRunsStore.rows[0]?.summary).toMatchObject({
      kind: "prices",
      mtgjsonVersion: "5.2.2",
    });
  });

  it("does not fail the sync when a heartbeat update throws transiently", async () => {
    const { sync, syncRunsStore, logger } = setupSync();
    syncRunsStore.setFailHeartbeats(true);

    await sync.queueSync("prices");
    const result = await sync.runNextQueuedSync();

    expect(result?.status).toBe("succeeded");
    expect(logger.warn).toHaveBeenCalledWith(
      "sync heartbeat failed",
      expect.objectContaining({ runId: 1 }),
    );
  });

  it("does not race a fresh running row, but recovers a stale running row and claims the next queued one", async () => {
    const clock = manualClock("2026-12-10T04:00:00Z");
    const { sync, syncRunsStore } = setupSync({ clock });

    // Seed an active running row and a second queued row behind it.
    await syncRunsStore.repository.queue({
      kind: "prices",
      requestedBy: null,
      requestedAt: clock.now(),
    });
    const active = await syncRunsStore.repository.claimNext(clock.now());
    expect(active?.id).toBe(1);

    await syncRunsStore.repository.queue({
      kind: "prices",
      requestedBy: null,
      requestedAt: new Date("2026-12-10T04:01:00Z"),
    });

    // 10 minutes later with a fresh heartbeat at 04:08: active run is NOT stale, so claim returns null.
    clock.set("2026-12-10T04:08:00Z");
    await syncRunsStore.repository.heartbeat(1, clock.now());
    clock.set("2026-12-10T04:10:00Z");
    expect(await sync.runNextQueuedSync()).toBeNull();
    expect(syncRunsStore.rows[0]?.status).toBe("running");

    // Advance past SYNC_RUN_STALE_MS since the last heartbeat (04:08 + 15m = 04:23).
    clock.set(new Date(Date.parse("2026-12-10T04:08:00Z") + SYNC_RUN_STALE_MS));
    const result = await sync.runNextQueuedSync();

    expect(result?.run.id).toBe(2);
    expect(result?.status).toBe("succeeded");
    expect(syncRunsStore.rows[0]).toMatchObject({
      id: 1,
      status: "failed",
      summary: null,
      error: "timed out (no heartbeat from worker)",
    });
    expect(syncRunsStore.rows[1]?.status).toBe("succeeded");
  });
});
