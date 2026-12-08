#!/usr/bin/env bash
# Spins up a throwaway PostgreSQL 16 server, applies Supabase stubs + all migrations,
# then runs the RLS / constraint test suite. Usage: bash supabase/tests/run-db-tests.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
WORK="$(mktemp -d)"
chmod 777 "$WORK"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then RUN_AS=(runuser -u postgres --); fi
"${RUN_AS[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p 54329 -k $WORK -c listen_addresses=''" -l "$WORK/pg.log" -w start >/dev/null
trap '"${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m fast stop >/dev/null; rm -rf "$WORK"' EXIT
export PGHOST="$WORK" PGPORT=54329 PGUSER=postgres
createdb forma
psql -q -v ON_ERROR_STOP=1 -d forma -f "$HERE/00_supabase_stubs.sql"
for f in "$ROOT"/migrations/*.sql; do
  echo "applying $(basename "$f")"
  psql -q -v ON_ERROR_STOP=1 -d forma -f "$f"
done
echo "running tests"
psql -q -v ON_ERROR_STOP=1 -d forma -f "$HERE/rls_test.sql"
