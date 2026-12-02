#!/usr/bin/env bash
# Everything needed to use the app locally, in one command (`pnpm dev:all`):
# the database, any new migrations, the web app, and the worker (nightly sync + "Sync now").
# Ctrl+C stops the web app and the worker. Postgres keeps running (`pnpm db:stop` stops it).
set -euo pipefail
cd "$(dirname "$0")/../.."

scripts/dev/db.sh start
pnpm --silent db:migrate

# When this script exits (Ctrl+C or the web app stopping), stop everything it started.
# `kill 0` signals the whole process group: the worker and the web app.
trap 'trap - EXIT INT TERM; kill 0 2>/dev/null; wait' EXIT INT TERM

# Both write to the terminal and to .dev/logs/ (design doc 78), so an error from an hour ago can
# still be read: `less -R .dev/logs/app.log`. Each start keeps the previous run as *.1.log.
mkdir -p .dev/logs
for name in app worker; do
  if [ -f ".dev/logs/$name.log" ]; then mv ".dev/logs/$name.log" ".dev/logs/$name.1.log"; fi
done
# Colours survive the pipe to the terminal; the files get the same lines without them.
export FORCE_COLOR=1
keep_log() { tee >(sed -u 's/\x1b\[[0-9;]*m//g' >>".dev/logs/$1.log"); }

# The worker in the background, each of its lines labelled so they stand out from the app's.
# It exits on purpose when one of its loops fails (as Docker restarts it in production), so it
# is started again here.
(
  while true; do
    pnpm --silent worker schedule
    echo "worker exited (status $?); starting it again in 5 seconds"
    sleep 5
  done
) 2>&1 | keep_log worker | sed -u 's/^/[worker] /' &

pnpm --silent dev 2>&1 | keep_log app
