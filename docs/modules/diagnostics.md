# Diagnostics: finding bugs without reading raw logs

Errors the server and worker throw, grouped by where they were thrown, on Admin → Diagnostics. Code:
`src/modules/diagnostics`, the catch points in `src/server/error-capture.ts`, `src/instrumentation.ts`,
`src/app/_llm-tools/mcp.ts` and `worker/commands/schedule.ts`. Design doc 78 (steps 1–2 built;
outcomes, the player trail and browser errors are steps 3–4). Alerts come from Grafana in the homelab,
not from the app.

1. **Every thrown server or worker error is stored once,** wherever it is caught first: Next's
   `onRequestError` (pages, routes, actions), the server-action wrappers, the MCP tool handler, and the
   worker's jobs and commands. Next's redirects and `notFound()` are not errors. (invariant 3;
   `error-capture.ts` `withErrorCapture`, `error-recorder.ts` `alreadyCaptured`)
2. **Storing never slows or breaks the request:** `capture` only queues; a timer stores the queue every
   2 seconds (at once at 100) on a connection of its own, so an error inside a transaction that rolls
   back is still stored. A failure to store is logged and dropped, never retried or captured. (invariants
   1–2; `error-recorder.ts`, `diagnostics.int.test.ts`)
3. **"The same error" is one group:** same type, Postgres code and constraint, and the top three
   frames in `src/` or `worker/` (no line numbers). Without our own frames (a bundled build), the
   operation and the normalized message decide. (§3; `fingerprint.ts`, `diagnostics.test.ts`)
4. **No player data is stored:** messages lose quoted text, ids and numbers; the stack's first line is
   rebuilt from the normalized message; Postgres's `detail` is dropped; paths are route patterns. (invariant
   4; `captured-error.ts`)
5. **A resolved group that happens again in another build reopens;** in the build it was resolved in, it
   only counts. Ignoring needs a reason. (invariant 6, §7; `error-status.ts`)
6. **One log line per group, not per occurrence,** for Grafana: `new error group` when first stored,
   `error group came back` on a regression, both at `error` level with scope `diagnostics`; worker jobs
   write `job failed` with their `job`. (invariants 10–11; `error-recorder.test.ts`)
7. **Retention:** occurrences 30 days, but always each group's newest 20; groups stay. The worker prunes
   at start and once a day. (invariant 7; `manage-errors.ts` `pruneErrors`)
8. **Errors that are expected to be skipped still say so:** EDHREC and Spellbook sync failures, artwork
   downloads (one line per pass), preview cast curves, unembeddable PDF images and "bought but could not
   open" are `warn` lines; an override file that exists but can't be read is a sync problem, not "no
   override". (§11)

## Open decisions

- The "N new since you last looked" count (§13 decision 4) needs per-admin state; the list has a "new in
  this build" filter for now.
