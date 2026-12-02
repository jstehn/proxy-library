#!/usr/bin/env bash
# Rebuild the production database's indexes after the C library under Postgres changed, then
# record the new collation version, so Postgres stops warning "collation version mismatch" on
# every connection (2026-12: about 99% of the db container's log lines).
#
#   scripts/ops/refresh-collation.sh
#
# Why it happens: the database was created by an image with glibc 2.41 and now runs on one with
# 2.36. Text sorts can differ between the two, so indexes on text columns may be ordered wrongly;
# rebuilding them is the fix Postgres asks for.
#
# Safe to run while the app is up: the app database is rebuilt CONCURRENTLY (reads and writes go
# on), and only the system catalogs and the two tiny built-in databases lock briefly. Takes a few
# minutes. Needs DEPLOY_HOST in deploy/local.env (see docs/deploy.md).
set -euo pipefail

cd "$(dirname "$0")/../.."
# shellcheck disable=SC1091
source deploy/local.env
CONTAINER="proxylib-stack-db-1"

# shellcheck disable=SC2016 # $POSTGRES_USER and $database expand inside the container
ssh -o BatchMode=yes "$DEPLOY_HOST" "docker exec $CONTAINER sh -c '
  set -e
  # Hides the mismatch warning every connection prints, keeps real errors and stops on them.
  run() {
    status=0
    psql -U \"\$POSTGRES_USER\" -X -v ON_ERROR_STOP=1 -q \"\$@\" 2>/tmp/psql-errors || status=\$?
    grep -v -e \"collation version\" -e \"Rebuild all objects\" /tmp/psql-errors >&2 || true
    return \$status
  }
  date
  # Each -c runs on its own: REINDEX CONCURRENTLY cannot run inside a transaction.
  run -d tcg -c \"REINDEX (VERBOSE) DATABASE CONCURRENTLY tcg\"
  run -d tcg -c \"REINDEX SYSTEM tcg\" -c \"ALTER DATABASE tcg REFRESH COLLATION VERSION\"
  for database in postgres template1; do
    run -d \$database -c \"REINDEX DATABASE \$database\" -c \"REINDEX SYSTEM \$database\" \
      -c \"ALTER DATABASE \$database REFRESH COLLATION VERSION\"
  done
  echo \"Indexes left invalid (should be 0):\"
  run -d tcg -Atc \"select count(*) from pg_index where not indisvalid\"
  run -d postgres -Atc \"select datname, datcollversion from pg_database where datallowconn\"
  date
'"
