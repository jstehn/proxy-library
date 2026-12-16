<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Git Worktrees

Multiple agents/sessions may work on this repository concurrently. Always do feature or fix work in a dedicated git worktree (e.g., `git worktree add ../tcg-virtual-library-<branch> -b <branch>`) rather than editing directly in the main working copy, so concurrent sessions do not collide or stash over each other's changes.
