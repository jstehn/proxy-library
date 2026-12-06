#!/usr/bin/env bash
# Summarize the app's `perf` log lines from the server's journal, per operation: how often it ran,
# and its median and worst wall time, queries, "other" time and most repeated statement.
#
#   scripts/ops/perf-summary.sh                      # the last 3 days
#   scripts/ops/perf-summary.sh "1 day ago"
#   scripts/ops/perf-summary.sh --queries "1 day ago"  # single statements over 200ms, by shape
#
# Reads only. The containers log to journald, which keeps history across restarts and deploys.
# Needs DEPLOY_HOST in deploy/local.env (see docs/deploy.md) and `jq` here.
set -euo pipefail

cd "$(dirname "$0")/../.."
# shellcheck disable=SC1091
source deploy/local.env
MODE="operations"
if [[ "${1:-}" == "--queries" ]]; then
  MODE="queries"
  shift
fi
SINCE="${1:-3 days ago}"
CONTAINER="proxylib-stack-app-1"

if [[ "$MODE" == "queries" ]]; then
  # One `slow query` line per statement over 200ms (scope "perf.query"), from the app and the
  # worker. Values are already stripped, so the same query with other ids groups together.
  ssh -o BatchMode=yes "$DEPLOY_HOST" \
    "journalctl CONTAINER_NAME=$CONTAINER CONTAINER_NAME=proxylib-stack-worker-1 --since '$SINCE' --no-pager -o cat | grep -F '\"scope\":\"perf.query\"' || true" |
    jq -rs '
      def median: sort | .[(length / 2 | floor)];
      group_by(.sql)
      | map({
          sql: .[0].sql,
          runs: length,
          medianMs: (map(.durationMs) | median),
          worstMs: (map(.durationMs) | max),
          where: (map(.operation // .job // "?") | group_by(.) | sort_by(-length)
                  | map("\(.[0]) \(length)x") | .[0:3] | join(", "))
        })
      | sort_by(-(.runs * .medianMs))
      | (["RUNS","MEDIAN_MS","WORST_MS","WHERE","STATEMENT"] | @tsv),
        (.[] | [.runs, .medianMs, .worstMs, .where, .sql] | @tsv)
    ' | column -t -s $'\t'
  exit 0
fi

ssh -o BatchMode=yes "$DEPLOY_HOST" \
  "journalctl CONTAINER_NAME=$CONTAINER --since '$SINCE' --no-pager -o cat | grep -E '^perf |\"scope\":\"perf\"'" |
  # Before design doc 78 a line was `perf {json}`; now it is a JSON log line with scope "perf".
  sed 's/^perf //' |
  jq -rs '
    def median: sort | .[(length / 2 | floor)];
    group_by(.label)
    | map({
        label: .[0].label,
        runs: length,
        medianMs: (map(.wallMs) | median),
        worstMs: (map(.wallMs) | max),
        medianQueries: (map(.sqlCount) | median),
        worstQueries: (map(.sqlCount) | max),
        medianOtherMs: (map(.otherMs // 0) | median),
        repeated: (map(select(.repeatedSqlCount > 0)) | sort_by(-.repeatedSqlCount) | .[0]
                   | if . == null then "" else "\(.repeatedSqlCount)x \(.repeatedSql)" end)
      })
    | sort_by(-(.runs * .medianMs))
    | (["OPERATION","RUNS","MEDIAN_MS","WORST_MS","MED_SQL","MAX_SQL","MED_OTHER_MS","MOST_REPEATED_STATEMENT"] | @tsv),
      (.[] | [.label, .runs, .medianMs, .worstMs, .medianQueries, .worstQueries, .medianOtherMs, .repeated] | @tsv)
  ' | column -t -s $'\t'
