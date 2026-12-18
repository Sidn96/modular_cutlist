#!/usr/bin/env bash
# Build, back up, migrate and start Panelura on this host.
# Usage (from the repository root on the server):
#   scripts/deploy.sh staging
#   scripts/deploy.sh production --yes-production    # only after staging acceptance and written go-live approval
# Reads /etc/panelura/<target>.compose.env (templates in infrastructure/deployment/). Never prints secrets.
# On a machine without root (e.g. a Mac behind a Cloudflare Tunnel) override the folders:
#   PANELURA_ENV_DIR=~/.panelura PANELURA_BACKUP_DIR=~/.panelura/backups scripts/deploy.sh staging
set -euo pipefail

target="${1:-}"
case "$target" in
  staging|production) ;;
  *) echo "usage: scripts/deploy.sh staging|production [--yes-production]" >&2; exit 2 ;;
esac
if [[ "$target" == production && "${2:-}" != --yes-production ]]; then
  echo "Refusing: production deploys need --yes-production (and the go-live approval in docs/GO_LIVE_CHECKLIST.md)." >&2
  exit 2
fi

env_dir="${PANELURA_ENV_DIR:-/etc/panelura}"
compose_env="$env_dir/${target}.compose.env"
[[ -r "$compose_env" ]] || { echo "Missing $compose_env (copy infrastructure/deployment/${target}.compose.env.example)." >&2; exit 1; }
value() { grep -E "^$1=" "$2" | tail -n1 | cut -d= -f2- || true; }
api_env="$(value API_ENV_FILE "$compose_env")"
[[ -n "$api_env" && -r "$api_env" ]] || { echo "API_ENV_FILE in $compose_env must point to a readable file." >&2; exit 1; }
[[ "$(value APP_ENV "$api_env")" == "$target" ]] || { echo "APP_ENV in $api_env is not '$target'." >&2; exit 1; }
for f in "$compose_env" "$api_env"; do
  [[ "$(stat -c %a "$f" 2>/dev/null || stat -f %Lp "$f")" == 600 ]] || echo "warning: $f should be chmod 600" >&2
done

project="panelura-${target}"
profiles=()
[[ -n "$(value TUNNEL_TOKEN "$compose_env")" ]] && profiles+=(--profile tunnel)
dc() { docker compose -p "$project" --env-file "$compose_env" -f infrastructure/docker/compose.prod.yml ${profiles[@]+"${profiles[@]}"} "$@"; }

echo "==> $target: release $(git describe --always --dirty)"
dc build

echo "==> database up"
dc up -d postgres 2>/dev/null || true   # no-op for a managed database

echo "==> backup before migrating"
backup_dir="${PANELURA_BACKUP_DIR:-/var/backups/panelura}/${target}"
mkdir -p "$backup_dir"
backup="$backup_dir/panelura-$(date -u +%Y%m%dT%H%M%SZ).dump"
migrate_url="$(value DATABASE_URL_MIGRATE "$api_env")"
network=()
docker network inspect "${project}_default" >/dev/null 2>&1 && network=(--network "${project}_default")
docker run --rm ${network[@]+"${network[@]}"} -e PGURL="$migrate_url" postgres:17-alpine \
  sh -c 'pg_dump --format=custom --no-owner --no-privileges "$PGURL"' > "$backup"
[[ -s "$backup" ]] || { echo "Backup is empty: not migrating." >&2; exit 1; }
echo "    $backup ($(du -h "$backup" | cut -f1))"
ls -1t "$backup_dir"/panelura-*.dump | tail -n +15 | xargs -r rm --   # keep the newest 14

echo "==> migrate (forward-only)"
dc --profile migrate run --rm migrate

echo "==> start"
dc up -d

echo "==> smoke test"
site="$(value SITE_ADDRESS "$compose_env" | cut -d, -f1 | tr -d ' ')"
probe() {
  if [[ "$site" == :* ]]; then dc exec -T web wget -qO- http://127.0.0.1/readyz
  else curl -fsS "https://${site}/readyz"; fi
}
for i in $(seq 1 30); do
  if probe >/dev/null 2>&1; then echo "    /readyz OK"; exit 0; fi
  sleep 2
done
echo "Smoke test failed: /readyz did not answer. Check: docker compose -p $project logs api" >&2
exit 1
