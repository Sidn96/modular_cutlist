#!/usr/bin/env bash
# Run a local PostgreSQL 17 without Docker (same port, roles and databases as docker-compose.yml).
# Data lives in .pgdata/ (git-ignored). Usage: scripts/db-native.sh start|stop
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN="${PGBIN:-$(brew --prefix postgresql@17 2>/dev/null)/bin}"
DATA=.pgdata
PORT=5433
export LC_ALL="${LC_ALL:-en_US.UTF-8}"
case "${1:-start}" in
  start)
    if [ ! -d "$DATA" ]; then
      "$PGBIN/initdb" -D "$DATA" -U panelura --auth=scram-sha-256 --pwfile=<(printf 'panelura') -E UTF8 --locale=C >/dev/null
    fi
    "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -l "$DATA/server.log" -w start
    export PGPASSWORD=panelura
    "$PGBIN/psql" -h 127.0.0.1 -p $PORT -U panelura -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
SELECT 'CREATE DATABASE panelura OWNER panelura' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'panelura')\gexec
SELECT 'CREATE DATABASE panelura_test OWNER panelura' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'panelura_test')\gexec
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'panelura_app') THEN CREATE ROLE panelura_app LOGIN PASSWORD 'panelura_app'; END IF;
END $$;
GRANT CONNECT ON DATABASE panelura TO panelura_app;
GRANT CONNECT ON DATABASE panelura_test TO panelura_app;
SQL
    echo "PostgreSQL running on 127.0.0.1:$PORT (local development credentials only)." ;;
  stop) "$PGBIN/pg_ctl" -D "$DATA" -w stop ;;
esac
