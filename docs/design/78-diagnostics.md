# Design: Diagnostics (logger, error tracking, outcomes, player trail)

- **Phase:** platform, built in four small steps (§14)
- **Status:** Draft → In review → **Approved** (2026-12-01)
- **Related ADRs:** 0001 (modular monolith), 0003 (Result types: expected failures vs defects), 0008 (injected clock), 0009 (lint enforces the architecture)
- **Lesson:** yes (structured logs as data, `AsyncLocalStorage` context, Next's `instrumentation.ts` and `instrumentation-client.ts`, fingerprinting and grouping errors, write-behind buffering, retention)
- **Module page:** new `docs/modules/diagnostics.md`; `docs/modules/platform.md` and `docs/deploy.md` gain a "Finding bugs" section

## 1. Purpose & scope

Give the admin tools to **find bugs without reading raw logs**: every crash grouped and counted,
every action's outcome, browser errors, and what a player did just before something broke. All
in-house: Postgres tables, Admin pages, no new services (decided 2026-12-01).

Why now: a 2026-12-01 bug hunt against production found real bugs that only showed up by
hand-grepping the host journal (authentik sign-in silently off every day after the 05:05 restart;
a worker that can run half-dead). The logs had no levels, no context, and 60-line `pg` object
dumps; many failures were swallowed with no log at all (§11).

**In scope:** a logger; grouped server, worker and browser errors with stacks; an event per page,
action, MCP tool call, route and worker job with its outcome (ok, `Result` error kind, or defect)
and timing; a per-player trail; Admin → Diagnostics pages; retention.

**Also in scope:** announcing big errors through the ntfy server already running on the host
(§5 `announceErrors`), never more than a handful a day.

**Out of scope:** product analytics beyond outcomes (funnels, retention cohorts), session replay,
shipping logs off the host, distributed tracing, an admin MCP tool for diagnostics (declined
2026-12-01). `activity_events` stays what it is: the player-facing feed of domain events, not
telemetry.

**Why not Prometheus, Grafana or Loki** (considered 2026-12-01): Prometheus stores numbers over
time and alerts on thresholds. It can't say which error, where it was thrown, or what the player
did first, which is what finding bugs needs. Loki would make raw lines searchable, but they'd still
be ungrouped. For one app on one host, each is 0.5–1 GB of extra containers to run and back up. Host health (memory,
disk, container restarts) is a separate homelab concern, better served by a light tool such as
Beszel or Netdata. A `/metrics` endpoint can be added later from `operation_events` if
Prometheus ever arrives.

## 2. Ubiquitous language

| Term            | Meaning in this codebase                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------- |
| log event       | One line on stdout: `time`, `level`, `scope`, `message`, context fields. Not stored in Postgres |
| operation       | One page render, server action, MCP tool call, route request or worker job                      |
| outcome         | How an operation ended: `ok`, `failed` (a `Result` error, with its `kind`) or `defect` (thrown) |
| operation event | The stored row for one operation: label, outcome, timing, request, player                       |
| error group     | All occurrences of "the same" error, found by its fingerprint                                   |
| occurrence      | One time an error happened: stack, request, player, build, digest                               |
| fingerprint     | A hash of an error's type and where it was thrown, ignoring ids and line noise                  |
| trail           | A player's operation events (and browser errors) in time order, e.g. the 20 before a crash      |
| build           | The deployed commit (`IMAGE_TAG`, `dev` locally), so a fix and a regression are visible         |
| digest          | The id Next gives a server error; shown to the player, stored on the occurrence                 |

## 3. Domain model

```ts
// --- src/shared/logger: a thin wrapper over pino, runs in app, worker and tests ----------
// pino with no transports (no worker threads): JSON to stdout in production, pino-pretty as an
// in-process stream in development. Next already lists pino and pino-pretty as server-external
// packages, so no next.config change. Redaction uses pino's `redact`, context its `mixin()`
// reading the request's AsyncLocalStorage store, errors a custom serializer (§4 invariant 4).
// The wrapper keeps the call shape `logger.info(message, fields)` so code reads in full words.
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Readonly<Record<string, string | number | boolean | null | undefined>>;

export type Logger = Readonly<{
  debug: (message: string, fields?: LogFields) => void;
  info: (message: string, fields?: LogFields) => void;
  warn: (message: string, fields?: LogFields & { error?: unknown }) => void;
  error: (message: string, fields?: LogFields & { error?: unknown }) => void;
  with: (fields: LogFields) => Logger; // e.g. logger.with({ draftId }) inside a loop
}>;

// --- src/modules/diagnostics/domain -----------------------------------------------------
export type OperationKind = "page" | "action" | "tool" | "route" | "job";
export type ErrorSource = "server" | "worker" | "browser";

export type Outcome =
  | { kind: "ok" }
  | { kind: "failed"; errorKind: string } // a Result error the code expected (ADR 0003)
  | { kind: "defect"; fingerprint: Fingerprint }; // something threw

/** Value object. */
export type OperationEvent = Readonly<{
  occurredAt: Date;
  requestId: string;
  sessionId: string | null; // a random id in a first-party cookie, ties browser and server
  userId: UserId | null;
  kind: OperationKind;
  label: string; // "page:/decks/:id", "action:buySingle", "tool:edit_deck", "job:sync"
  outcome: Outcome;
  wallMs: number;
  sqlCount: number;
  build: string;
}>;

/** Value object: a thrown error, made safe to store. */
export type CapturedError = Readonly<{
  source: ErrorSource;
  name: string; // "TypeError", "DatabaseError", "RangeError"
  message: string; // ids, numbers and quoted values replaced by placeholders
  stack: string | null;
  causes: readonly { name: string; message: string }[]; // error.cause chain, depth 3
  postgres: { code: string; constraint: string | null; table: string | null } | null;
  digest: string | null;
  path: string | null;
}>;

/** Aggregate: one row per fingerprint. */
export type ErrorGroup = Readonly<{
  fingerprint: Fingerprint;
  source: ErrorSource;
  title: string; // "RangeError: ledger entry size must be positive"
  firstSeenAt: Date;
  lastSeenAt: Date;
  count: number;
  playersAffected: number;
  status: ErrorStatus;
  firstBuild: string;
  lastBuild: string;
}>;

export type ErrorStatus =
  | { kind: "open" }
  | { kind: "resolved"; inBuild: string; at: Date } // reopens if it happens in a later build
  | { kind: "ignored"; reason: string };
```

`fingerprintOf(error)` is pure: SHA-1 of `name`, the normalized message for errors with no usable
stack, the Postgres `code` and `constraint` when present, and the top three stack frames **inside
`src/` or `worker/`** (file and function, no line numbers, so a deploy that shifts lines keeps the
group).

## 4. Invariants

1. Recording diagnostics never breaks or slows the thing being recorded: writes are buffered and
   flushed off the request path, every failure inside diagnostics is caught and goes to stdout only.
2. An occurrence is stored even when the operation's transaction rolls back (the writer uses its
   own connection, never the request's unit of work).
3. Every thrown server error is captured once: by `onRequestError` for pages and routes, by the
   action and tool wrappers for actions and tools, by the worker's job wrapper for jobs. A
   `captured` marker on the error prevents a second record.
4. Secrets and personal data never reach storage or stdout: fields named like `password`, `secret`,
   `token`, `authorization`, `cookie`, `email` are redacted; SQL parameters, action inputs and
   request bodies are not stored; messages are normalized (ids, numbers, quoted values).
5. Browser reports are bounded: at most 20 per session per minute, 8 KB each, same-origin only,
   and only from signed-in players. The rest are dropped and counted.
6. A resolved group that happens again in a **later** build reopens (a regression); in the same
   build it only counts.
7. Retention: operation events 30 days, occurrences 30 days but always the latest 20 per group,
   groups forever (they are small). The worker prunes once a day.
8. Every stdout line in production is one JSON object; development prints readable lines.
9. The worker exits non-zero when a loop dies or on an unhandled rejection, so Docker restarts it.
10. Announcements are rare and never repeat: an error group triggers at most one announcement per
    24 hours, whatever its count, and at most 5 announcements go out per day. After the fifth, one
    final "and N more today, see Admin → Diagnostics" message goes out and nothing else is sent until
    the next day. If ntfy fails, the failure is logged and nothing is retried.
11. Only big errors are announced (§5 `announceErrors`): a crash on a page or action that players
    use, not one bad browser tab or a failure the code expected.

## 5. Use cases

| Use case             | Actor / authz         | Input                         | Output / effect                                                                  | Errors (`kind`)           | Transaction?                     |
| -------------------- | --------------------- | ----------------------------- | -------------------------------------------------------------------------------- | ------------------------- | -------------------------------- |
| `recordOperation`    | system (wrappers)     | `OperationEvent`              | queued, flushed in batches                                                       | none (never fails)        | own, batched                     |
| `captureError`       | system                | `unknown` thrown + context    | group upserted, occurrence stored, logged                                        | none                      | own, batched                     |
| `reportBrowserError` | signed-in player      | message, stack, url, release  | as `captureError` with source `browser`                                          | `RateLimited`, `TooLarge` | own                              |
| `listErrorGroups`    | admin                 | status, source, since         | groups with counts and a 14-day sparkline                                        |                           | read                             |
| `errorGroupDetail`   | admin                 | fingerprint                   | latest stacks, occurrences, builds, players                                      | `NotFound`                | read                             |
| `trailFor`           | admin                 | occurrence (or player + time) | the 20 operations and browser errors before it                                   | `NotFound`                | read                             |
| `outcomeSummary`     | admin                 | since, kind                   | per label: calls, ok / each error kind / defects, p50/p95 ms, vs previous period |                           | read                             |
| `setErrorStatus`     | admin                 | fingerprint, status           | resolve / ignore / reopen                                                        | `NotFound`                | yes                              |
| `pruneDiagnostics`   | worker (daily)        | now                           | old rows deleted per invariant 7                                                 |                           | yes                              |
| `announceErrors`     | worker (every minute) | now                           | ntfy messages for big errors, per invariants 10–11                               | none (logged)             | reads, then marks `announced_at` |

**What counts as big** (`isWorthAnnouncing`, pure, unit-tested). A group is announced once its
**trigger** is met and it hasn't been announced in the last 24 hours:

| Trigger           | Rule                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------- |
| New and spreading | a new server or worker group with 3+ occurrences or 2+ players within 15 minutes            |
| Regression        | a resolved group happens again in a later build (one message, even if it happens once)      |
| Spike             | an open group runs 10 times its usual hourly rate, with at least 20 occurrences in the hour |
| Worker job down   | the same job (sync, draft timers) has failed 3 times in a row                               |
| Browser           | a browser group reaching 3+ players within an hour (one player's broken tab is not big)     |

Never announced: `failed` outcomes (expected `Result` errors), ignored groups, and anything in
the first 5 minutes after a deploy or a database restart (the daily 05:05 restart would otherwise
page every morning; a real problem is still failing after 5 minutes).

A message reads: `Proxy Library: new error, 7× for 3 players in 15 min: RangeError: ledger entry
size must be positive (action:resetPlayer). Build cec8e2f.` It links to the group's page.
Configuration: `NTFY_URL` and `NTFY_TOPIC` (optional; unset means announcements are off and the
Errors page shows a note saying so), and an optional `NTFY_TOKEN` stored as a secret.

Where each signal comes from:

| Signal           | Hook                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pages            | `page-metrics.ts` already opens a metric store per render: it also records the operation                                                                                             |
| Server actions   | `wrapObservedAction`: outcome from the returned value (`{ ok: false, error: { kind } }` → `failed`), a throw → `defect`                                                              |
| MCP / HTTP tools | `callTool` in `src/app/_llm-tools/registry.ts`: `outcome.ok` or `outcome.error.kind`                                                                                                 |
| Routes           | `onRequestError` in `src/instrumentation.ts` for defects; the SSE and PDF routes record their own operation                                                                          |
| Worker jobs      | a `runJob(name, work)` wrapper around each loop iteration (sync, timers, valuing, rules)                                                                                             |
| Browser errors   | `src/instrumentation-client.ts`: `error` and `unhandledrejection` → `navigator.sendBeacon("/api/diagnostics/browser-errors")`; `src/app/global-error.tsx` and `error.tsx` report too |
| Player context   | the metric store gains `requestId`, `sessionId`, `userId`; the logger and recorder read it                                                                                           |

## 6. Ports

```ts
// src/modules/diagnostics/application/ports.ts
export type DiagnosticsWriter = Readonly<{
  writeOperations: (events: readonly OperationEvent[]) => Promise<void>;
  writeErrors: (
    errors: readonly { captured: CapturedError; at: Date; context: ErrorContext }[],
  ) => Promise<void>;
}>;
```

Adapters: `DrizzleDiagnosticsWriter` (its own small pool of 1 connection), and
`RecordingDiagnosticsWriter` in `testing/` for unit tests. The buffer in front of it
(`createDiagnosticsBuffer({ writer, clock, logger, flushEveryMs: 2000, maxBatch: 100 })`) is pure
application code with an injected clock, so it is unit-testable. On shutdown it flushes once.

The logger is shared infrastructure like `Clock`: application code receives one in `dependencies`;
tests pass `createRecordingLogger()`.

## 7. State machines

Error group status:

| From     | Event                                 | To                    |
| -------- | ------------------------------------- | --------------------- |
| open     | admin resolves (in the current build) | resolved              |
| open     | admin ignores (with a reason)         | ignored               |
| resolved | occurs in a later build               | open                  |
| resolved | occurs in the same build              | resolved (count only) |
| ignored  | admin reopens                         | open                  |

## 8. Persistence

New tables owned by `diagnostics` (one migration per build step):

- `operation_events`: `id bigserial`, `occurred_at timestamptz`, `request_id text`, `session_id text null`,
  `user_id text null` (no foreign key: a deleted player's history may stay until pruned), `kind text`
  (check), `label text`, `outcome text` (`ok` | `failed` | `defect`), `error_kind text null`,
  `fingerprint text null`, `wall_ms real`, `sql_count int`, `build text`.
  Indexes: `(occurred_at)`, `(label, occurred_at)`, `(user_id, occurred_at)`, `(session_id, occurred_at)`.
- `error_groups`: `fingerprint text pk`, `source`, `title`, `first_seen_at`, `last_seen_at`, `count int`,
  `status text` (check), `status_build text null`, `status_reason text null`, `first_build`, `last_build`,
  `announced_at timestamptz null`.
- `diagnostics_announcements`: `day date`, `count int`, `overflow_sent boolean` (the daily cap).
  `players_affected` is counted from occurrences, not stored.
- `error_occurrences`: `id bigserial`, `fingerprint` fk, `occurred_at`, `request_id`, `session_id`,
  `user_id`, `label`, `path`, `digest`, `build`, `stack text` (capped at 16 KB), `details jsonb`
  (causes, postgres fields, browser user agent and url). Index `(fingerprint, occurred_at desc)`.

Volume check: production records roughly 1–3 thousand operations a day today (perf log), so 30
days is under 100k rows. No partitioning needed.

The perf "last 100 operations" list in `observability.ts` then reads from `operation_events`
(and survives restarts); its in-memory ring buffer goes away.

## 9. Read models (queries)

**Admin → Diagnostics**, three tabs (the existing Performance page becomes the third):

1. **Errors.** Open groups first, ordered by last seen. Each row: title, source badge, count,
   players affected, a 14-day sparkline, first and last build. Filters: status, source, "new since
   last deploy". Detail: latest stack (with `src/` frames highlighted), the cause chain,
   occurrences, and per occurrence **"Show trail"**: the player's 20 previous operations and
   browser errors, with outcomes and timings. Buttons: resolve, ignore, reopen.
2. **Outcomes.** Per label over the chosen period: calls, ok rate, each `Result` error kind with
   its count, defects, p50/p95 time, and the change against the previous period. Sorted by "most
   unusual" (defects first, then the biggest jump in a failure kind), so "`StalePick` 40× today,
   2× last week" stands out.
3. **Performance.** As today, from stored events.

**Player trail** is also reachable from Admin → Players → a player.

## 10. Events emitted

None to the activity feed.

## 11. Patterns applied

- **Defects throw, expected failures return `Result`** (ADR 0003) is what makes outcomes
  meaningful: `failed` with a kind is the code working as designed, which is still worth counting
  (a spike is a symptom); `defect` is a bug.
- **Write-behind buffer** keeps diagnostics off the request path (invariant 1).
- **Lint enforces it** (ADR 0009): `no-console` in `src/**` and `worker/**`, except
  `src/shared/logger/` and `"use client"` files; `src/app` may import only the diagnostics
  module's `index.ts`.

Call sites to convert or stop swallowing (from the 2026-12-01 hunt):

- `worker/commands/schedule.ts`, `sync.ts`, `checks.ts`, `worker/index.ts`: every line, with run,
  draft and seat ids; each loop iteration becomes a job (per-draft inside `runTimers`).
- `src/shared/db/client.ts:185` pool error (the 60-line dump).
- `src/app/api/drafts/[id]/events/route.ts:43`, `pg-draft-events.ts` connect failure,
  `src/app/decks/[id]/proxies.pdf/route.ts:48`: add ids, capture.
- `src/app/admin/{invites,connectors,catalog}/actions.ts`: log (telling the admin is the backlog
  task "smaller findings from the 2026-12-01 hunt").
- Swallowed today, captured as `warn` **in step 2** (they sit in application code, which gets
  its logger, and later `captureError`, through `dependencies`): catalog sync's EDHREC and
  Spellbook `catch {}` (`sync.ts:199,208`), `artwork.ts:127`, `contents-overrides.ts:72` (only
  ENOENT is expected), `deck-previews.ts:233`, `pdf-lib-renderer.ts:62`, `store/actions.ts`
  `buyAndOpenAction`.
- Better Auth's own logger is routed through ours, so "Provider skipped" becomes an error group.
- One-off worker commands (`check-packs`, `sync`, `health`) print their report with
  `worker/print.ts`: a report for the person who ran them is not a log line.

## 12. Test plan

- Domain unit: `fingerprintOf` (same error from different ids → one group; line shifts → one
  group; different constraint → two groups), message normalization, redaction, status machine
  (regression reopens only in a later build), outcome classification of action return values.
- Domain unit: `isWorthAnnouncing`, one case per trigger; plus: a group failing 500 times in an
  hour announces once; the sixth big group of a day sends only the overflow line; nothing in the
  5 minutes after a restart; `failed` outcomes never; an ntfy failure is not retried.
- Application unit (fakes, fake clock): buffer batching, flush on size and time, flush on
  shutdown, writer failure goes to the logger and drops the batch, rate limit for browser reports.
- Logger unit: JSON vs pretty, levels, context through `await` and `Promise.all`, error
  serialization (cause chain, `pg` error trimmed, circular objects).
- Integration: an action that throws inside a transaction leaves an occurrence after rollback; a
  failed `Result` records `failed` with its kind; prune keeps the latest 20 per group.
- Worker unit: loops exit when one rejects (fake container).
- E2E: one test that triggers a browser error on a test-only page and sees it under Admin →
  Diagnostics.

## 13. Decisions (2026-12-01)

1. **Logger:** `pino`, the easy and standard choice, wrapped thinly (§3). No transports.
2. **Browser stacks:** stored as they are (minified); source maps only if groups prove unreadable.
3. **Trail privacy:** the account page and `platform.md` say, in one sentence, that the admin can
   see which pages and actions were used (names only, never what was typed).
4. **Announcements:** yes, through ntfy, only for big errors and with hard limits (§5, invariants
   10–11). The Errors page also shows "N new since you last looked".
5. **Admin MCP tool:** no.
6. **Prometheus / Grafana / Loki:** no (§1).

## 14. Build steps

One at a time, each its own tududi task and commit series:

1. **Logger and process hygiene.** `src/shared/logger` (pino), request context, `onRequestError`,
   error page shows the digest, worker exits when a loop dies, `dev:all` keeps `.dev/logs/`,
   `no-console` lint, the call sites in §11 outside application code.
2. **Error groups and announcements.** Tables, fingerprinting, buffered writer, server and worker
   capture, Admin → Diagnostics → Errors, `announceErrors` via ntfy, retention job, the
   application-code call sites in §11 (a `Logger` in `dependencies`).
3. **Outcomes and trail.** `operation_events`, wrappers for pages, actions, tools, routes and
   jobs, Outcomes tab, trail view, Performance tab from stored events, the account-page sentence.
4. **Browser errors.** `instrumentation-client.ts`, the beacon route, rate limits, the browser
   trigger for announcements.
