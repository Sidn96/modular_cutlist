#!/usr/bin/env bash
# Logical backup of the Panelura database (custom format, compressed).
# Usage: DATABASE_URL_MIGRATE=postgres://owner@host/db ./scripts/backup.sh [outdir]
set -euo pipefail
: "${DATABASE_URL_MIGRATE:?set DATABASE_URL_MIGRATE (owner role)}"
PGBIN="${PGBIN:-}"
out="${1:-backups}"
mkdir -p "$out"
file="$out/panelura-$(date -u +%Y%m%dT%H%M%SZ).dump"
"${PGBIN:+$PGBIN/}pg_dump" --format=custom --no-owner --no-privileges --file="$file" "$DATABASE_URL_MIGRATE"
echo "$file"
