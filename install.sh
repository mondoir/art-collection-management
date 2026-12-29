#!/usr/bin/env bash
# Install or start Mondoir Collection Manager from this folder. Needs Docker with
# Compose v2 and nothing else: no Node.js, no root, no download by this script.
# Server size, network and limits: SYSTEM-REQUIREMENTS.md.
# Safe to repeat. An existing .env and existing data are never replaced.
# Optional for a new installation: MONDOIR_CM_PORT=9000 ./install.sh
set -euo pipefail
cd "$(dirname "$0")"

fail() { printf '\nInstallation stopped: %s\n' "$1" >&2; exit 1; }
[ "$#" -eq 0 ] || fail "This script takes no arguments."
setting() { sed -n "s/^$1=//p" .env | tail -n 1 | tr -d '\r'; }
in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

command -v docker >/dev/null 2>&1 || fail "Docker is not installed. See https://docs.docker.com/get-started/get-docker/"
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is missing. See https://docs.docker.com/compose/install/"
docker info >/dev/null 2>&1 || fail "Docker does not answer. Start Docker, and check that this user may use it."

if [ ! -f .env ]; then
  project=$(printf %s "${COMPOSE_PROJECT_NAME:-${PWD##*/}}" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9_-]//g; s/^[_-]*//')
  if docker volume inspect "${project}_pgdata" >/dev/null 2>&1; then
    fail "a database of an earlier installation exists (Docker volume ${project}_pgdata), but its .env file is missing. Put the original .env back. New secrets would lock you out of that collection."
  fi
  if [ -z "${MONDOIR_CM_PORT:-}" ]; then
    MONDOIR_CM_PORT=8080
    while in_use "$MONDOIR_CM_PORT" && [ "$MONDOIR_CM_PORT" -lt 8099 ]; do MONDOIR_CM_PORT=$((MONDOIR_CM_PORT + 1)); done
  fi
  export MONDOIR_CM_PORT
fi
new_port=${MONDOIR_CM_PORT:-}
if [ ! -f .env ] && in_use "$new_port"; then
  fail "port $new_port is already used by another program. Choose another one: MONDOIR_CM_PORT=9000 ./install.sh"
fi
bash scripts/init-self-hosted.sh
# From here on .env decides. A variable of this shell would silently override it.
unset MONDOIR_CM_PORT POSTGRES_PASSWORD SESSION_SECRET
port=$(setting MONDOIR_CM_PORT)
port=${port:-8080}
if [ -z "$(docker compose ps --status running -q)" ] && in_use "$port"; then
  fail "port $port is already used by another program. Change MONDOIR_CM_PORT in .env and run this again."
fi

echo "Building and starting the containers. The first run takes minutes."
docker compose up -d --build || fail "Docker Compose reported the error above. Nothing was removed; correct it and run this again."

# Use the container's own client: the host may have neither curl nor wget.
ask() { docker compose exec -T collection-manager wget -qO- "http://127.0.0.1:8080$1" 2>/dev/null; }
tries=90
until ask /api/healthz | grep -q '"status":"ok"'; do
  tries=$((tries - 1))
  [ "$tries" -gt 0 ] || fail "the application did not become healthy within 3 minutes. Run 'docker compose logs collection-manager' to see why."
  sleep 2
done

printf '\nMondoir Collection Manager %s is running: http://127.0.0.1:%s\n' "$(cat VERSION)" "$port"
if ask /api/auth/setup-status | grep -q '"needsBootstrap":true'; then
  token=$(docker compose logs --no-log-prefix --tail 200 collection-manager | sed -n 's/.*"setupToken":"\([A-Za-z0-9_-]*\)".*/\1/p' | tail -n 1)
  [ -n "$token" ] || fail "the setup token is not in the recent log. Run 'docker compose restart collection-manager', then run this again."
  printf 'One-time setup token for the first administrator:\n\n  %s\n\n' "$token"
else
  echo "This collection already has an administrator. Sign in as usual."
fi
