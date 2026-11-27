#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
DEPLOY_HOST=${DEPLOY_HOST:-kleyapp.ru}
DEPLOY_USER=${DEPLOY_USER:-jabher}
DEPLOY_KEY=${DEPLOY_KEY:-$HOME/.ssh/id_ec25519_merklebonsai}
export SOPS_AGE_KEY_FILE=${SOPS_AGE_KEY_FILE:-$HOME/.config/sops/age/softline-forge.txt}
ssh_args=(-i "$DEPLOY_KEY" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes)
target="$DEPLOY_USER@$DEPLOY_HOST"
# Validate decryption before changing the remote deployment.
trap 'rm -f deploy/.env deploy/Caddyfile.rendered' EXIT
sops decrypt deploy/secrets.enc.json | python3 deploy/render-env.py deploy/.env deploy/Caddyfile.rendered
docker compose --env-file deploy/.env -f deploy/compose.yml config --quiet
ssh "${ssh_args[@]}" "$target" 'sudo install -d -m 0700 /opt/softline-forge'
COPYFILE_DISABLE=1 tar --no-xattrs --exclude=Caddyfile.rendered --exclude=.git --exclude=.evo --exclude=.env --exclude='.env.*' \
    --exclude=node_modules --exclude=.turbo --exclude=outputs --exclude=.data \
    --exclude=skills --exclude=tmp --exclude=dist --exclude=.idea \
    --exclude=.pnpm-store --exclude=mail-journal --exclude=outbox \
    -czf - . | ssh "${ssh_args[@]}" "$target" 'sudo tar -xzf - -C /opt/softline-forge'
ssh "${ssh_args[@]}" "$target" \
    'sudo sh -c "umask 077; cat > /opt/softline-forge/deploy/.env.new; mv /opt/softline-forge/deploy/.env.new /opt/softline-forge/deploy/.env"' < deploy/.env
ssh "${ssh_args[@]}" "$target" \
    'sudo docker network inspect softline-edge >/dev/null 2>&1 || sudo docker network create softline-edge'
ssh "${ssh_args[@]}" "$target" \
    'sudo sh -c "cd /opt/softline-forge && docker compose --env-file deploy/.env -f deploy/compose.yml up -d --build --wait --wait-timeout 180 && docker compose --env-file deploy/.env -f deploy/compose.yml ps"'

ssh "${ssh_args[@]}" "$target" 'sudo sh -c "umask 077; cat > /opt/softline-forge/deploy/Caddyfile.rendered"' < deploy/Caddyfile.rendered
ssh "${ssh_args[@]}" "$target" 'sudo bash /opt/softline-forge/deploy/install-edge.sh'
