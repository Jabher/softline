#!/usr/bin/env bash
set -euo pipefail
exec 9>/run/softline-edge.lock
flock -n 9 || exit 0
# Coordinate with the existing Kley release process.
exec 8>/opt/kley/release.lock
flock -n 8 || exit 0
edge=kley-demo-edge-1
[[ $(docker inspect -f '{{.State.Running}}' "$edge") == true ]]
if ! docker inspect -f '{{json .NetworkSettings.Networks}}' "$edge" | grep -q '"softline-edge"'; then
    docker network connect softline-edge "$edge"
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
docker cp "$edge:/etc/caddy/Caddyfile" "$work/current"
awk '/^# BEGIN SOFTLINE MANAGED$/{skip=1;next} /^# END SOFTLINE MANAGED$/{skip=0;next} !skip{print}' "$work/current" > "$work/next"
echo '# BEGIN SOFTLINE MANAGED' >> "$work/next"
cat /opt/softline-forge/deploy/Caddyfile.rendered >> "$work/next"
echo '# END SOFTLINE MANAGED' >> "$work/next"
cmp -s "$work/current" "$work/next" && exit 0
docker cp "$work/next" "$edge:/config/softline-candidate.caddy"
docker exec "$edge" caddy validate --config /config/softline-candidate.caddy --adapter caddyfile
install -d -m 0700 /opt/softline-forge/edge-backups
backup=/opt/softline-forge/edge-backups/$(date -u +%Y%m%dT%H%M%SZ).caddy
cp "$work/current" "$backup"
docker cp "$work/next" "$edge:/etc/caddy/Caddyfile"
if ! docker exec "$edge" caddy reload --address 127.0.0.1:2019 --config /etc/caddy/Caddyfile --adapter caddyfile; then
    docker cp "$work/current" "$edge:/etc/caddy/Caddyfile"
    exit 1
fi
