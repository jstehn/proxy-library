# Platform: deploying, installing and using it on a phone

Rules that belong to no module: how the stack starts in Docker and how the browser app behaves as an
installable PWA. Code: `docker-compose.yml`, `public/sw.js`, `src/app/globals.css`. Checked against
`refactor/main` (2026-11-20).

1. **Migrations run in a separate one-shot service,** so a failed migration stops the app and worker from
   starting instead of running half-migrated. (doc 11 §7.3; `docker-compose.yml` `migrate`)
2. **Config is read only from environment variables** (CLAUDE.md, `docs/deploy.md`); dev stays on Nix and
   direnv.
3. **The service worker never serves stale pages when online:** it caches only immutable assets, and
   when a navigation fails offline it serves the precached `/offline.html` instead of the browser's error
   page. (doc 49 §3 rules 3-4; `public/sw.js`)
4. **Touch targets** on coarse pointers are at least 44 px (`--target-size`); animation and box-shadow
   highlights degrade under `prefers-reduced-motion` and `forced-colors`. (doc 49 §3 rules 2 and 5;
   `globals.css`)
5. **Card previews and two-sided flipping** share `CardArt`, `CardView`, `CardPreviewDialog` (on
   native `<Dialog>`), and `CardPreviewGroup`: cards in a sequence support left/right edge taps,
   horizontal swipe, and `ArrowLeft`/`ArrowRight`; double-faced cards (`hasBackImage`) show a Flip
   control (`F` on keyboard) that resets to front on card change. (doc 73; `card-art.tsx`,
   `card-art-logic.test.ts`, `card-preview.tsx`)

6. **Logs are data** (doc 78): server code logs through `createLogger` (`src/shared/logger`, pino),
   never `console` (lint); production lines are JSON, development lines readable, tests silent.
   Errors are trimmed to name, message, stack, cause and Postgres's code/table/constraint, and
   fields named like secrets are hidden. Every uncaught server error is logged once, with the
   digest the error page shows (`src/instrumentation.ts`, `src/app/error.tsx`). The worker exits
   when a loop fails so Docker restarts it; `pnpm dev:all` restarts it too and keeps
   `.dev/logs/`. To help diagnose bugs, the admin can see which pages and actions a player's
   account used (names and timings only, never passwords or what they typed), and signed-in
   browsers send rate-limited client error reports to `/api/diagnostics/browser-errors`. (doc 78
   §4, §5, §13.3; `src/shared/logger`, `src/modules/diagnostics`, `worker/index.ts`)

## Not carried

- Doc 49 §3 rule 1 (WCAG AA contrast numbers in both themes) and the 320 px overflow check were not
  re-measured here; P33 (accessibility) and P31 (colour tokens) own them, and doc 49 stays the source
  until they finish.
