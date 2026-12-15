#!/usr/bin/env bash
# Aplica la migración en un Postgres local vacío y corre scripts/test.sql. Uso: PGPORT=5433 PGHOST=/tmp scripts/test-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists crm_test" -c "create database crm_test"
$P -d crm_test -f scripts/supabase-stub.sql
for f in supabase/migrations/*.sql; do $P -d crm_test -f "$f" 2>&1 | grep -v NOTICE || true; done
psql -U ${PGUSER:-postgres} -d crm_test -f scripts/test.sql
