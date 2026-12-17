#!/usr/bin/env bash
# Create the runtime role and the test database in the local Postgres container (idempotent).
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U cutlist >/dev/null 2>&1; do sleep 1; done
docker compose exec -T postgres psql -U cutlist -d cutlist -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cutlist_app') THEN
    CREATE ROLE cutlist_app LOGIN PASSWORD 'cutlist_app';
  END IF;
END $$;
SELECT 'CREATE DATABASE cutlist_test OWNER cutlist' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'cutlist_test')\gexec
GRANT CONNECT ON DATABASE cutlist TO cutlist_app;
GRANT CONNECT ON DATABASE cutlist_test TO cutlist_app;
SQL
echo "Local database ready."
