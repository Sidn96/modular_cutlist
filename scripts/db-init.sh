#!/usr/bin/env bash
# Create the runtime role and the test database in the local Postgres container (idempotent).
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U panelura >/dev/null 2>&1; do sleep 1; done
docker compose exec -T postgres psql -U panelura -d panelura -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'panelura_app') THEN
    CREATE ROLE panelura_app LOGIN PASSWORD 'panelura_app';
  END IF;
END $$;
SELECT 'CREATE DATABASE panelura_test OWNER panelura' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'panelura_test')\gexec
GRANT CONNECT ON DATABASE panelura TO panelura_app;
GRANT CONNECT ON DATABASE panelura_test TO panelura_app;
SQL
echo "Local database ready."
