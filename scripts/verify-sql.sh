#!/usr/bin/env bash
# Applies migrations to a throwaway Postgres database and runs the RLS tests.
# Usage: PGHOST=/tmp PGPORT=5433 PGUSER=postgres scripts/verify-sql.sh
set -euo pipefail
DB=enqor_verify_$$
cd "$(dirname "$0")/.."
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f supabase/tests/supabase_stub.sql
for f in supabase/migrations/*.sql; do
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$f"
done
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f supabase/tests/rls_test.sql
