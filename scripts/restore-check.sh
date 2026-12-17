#!/usr/bin/env bash
# Restore drill: restores a dump into a NEW scratch database and compares row counts with the source.
# Never touches the source database. The scratch database is dropped afterwards unless KEEP=1.
# Usage: SOURCE_URL=postgres://owner@host:port/db ADMIN_URL=postgres://owner@host:port/postgres ./scripts/restore-check.sh backup.dump
set -euo pipefail
: "${SOURCE_URL:?}"; : "${ADMIN_URL:?}"
dump="${1:?path to .dump}"
PGBIN="${PGBIN:-}"
bin() { echo "${PGBIN:+$PGBIN/}$1"; }
scratch="panelura_restore_check_$(date +%s)"
"$(bin psql)" "$ADMIN_URL" -qc "CREATE DATABASE $scratch"
target="${ADMIN_URL%/*}/$scratch"
trap '[ "${KEEP:-0}" = 1 ] || "$(bin psql)" "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS $scratch"' EXIT
"$(bin pg_restore)" --no-owner --no-privileges --dbname="$target" "$dump"
q="SELECT string_agg(t || '=' || n, ' ' ORDER BY t) FROM (SELECT relname AS t, (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.' || quote_ident(relname), false, true, '')))[1]::text::int AS n FROM pg_stat_user_tables WHERE schemaname='public') s"
a="$("$(bin psql)" "$SOURCE_URL" -Atc "$q")"
b="$("$(bin psql)" "$target" -Atc "$q")"
echo "source:   $a"
echo "restored: $b"
if [ "$a" = "$b" ]; then echo "RESTORE CHECK PASSED"; else echo "RESTORE CHECK FAILED"; exit 1; fi
