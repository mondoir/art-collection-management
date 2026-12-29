#!/usr/bin/env bash
set -euo pipefail

# Idempotent self-hosted initializer for Mondoir Collection Manager (Elastic License 2.0).
# - Generates strong random POSTGRES_PASSWORD, SESSION_SECRET and MONDOIR_CM_BACKUP_PASSPHRASE in .env (mode 0600) if absent.
# - Never adds or changes a backup passphrase in an existing .env: archives may depend on another one.
# - Validates existing .env files (rejecting CHANGE_ME placeholders or weak secrets) without overwriting them.
# - When invoked via sudo, preserves invoking user ownership on .env.
# - Never modifies host filesystem permissions on existing data directories or private files.
#   Application data lives in a Docker-managed named volume (app_data) owned by UID/GID 1001 (mode 0700).

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env"
if [ "$#" -ne 0 ]; then
  echo '[init] Unattended updates disabled. See HOST-UPDATER.md for existing service containment.' >&2
  exit 78
fi

TARGET_USER="${SUDO_USER:-$(id -un)}"
TARGET_GROUP="$(id -gn "$TARGET_USER" 2>/dev/null || id -gn)"
RUNNING_UNDER_SUDO=0
if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  RUNNING_UNDER_SUDO=1
fi
chown_to_invoking_user() {
  local target="$1"
  if [ "$RUNNING_UNDER_SUDO" -eq 1 ]; then
    chown "${TARGET_USER}:${TARGET_GROUP}" "$target"
  fi
}

gen_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    od -An -tx1 -N "$bytes" /dev/urandom | tr -d ' \n'
  fi
}

validate_env_file() {
  local file="$1"
  local pg_pass=""
  local sess_secret=""
  pg_pass="$(grep -E '^POSTGRES_PASSWORD=' "$file" | tail -n1 | cut -d= -f2- | tr -d '\r' || true)"
  sess_secret="$(grep -E '^SESSION_SECRET=' "$file" | tail -n1 | cut -d= -f2- | tr -d '\r' || true)"

  if [ -z "$pg_pass" ] || [[ "$pg_pass" == *CHANGE_ME* ]]; then
    echo "[init] ERROR: ${file} has a missing or placeholder POSTGRES_PASSWORD. Replace it with a strong random value (e.g. openssl rand -hex 16) before starting." >&2
    exit 1
  fi
  if [ -z "$sess_secret" ] || [[ "$sess_secret" == *CHANGE_ME* ]] || [ "${#sess_secret}" -lt 24 ]; then
    echo "[init] ERROR: ${file} has a missing, placeholder, or short SESSION_SECRET (minimum 24 characters; e.g. openssl rand -hex 32)." >&2
    exit 1
  fi
}

if [ ! -f "$ENV_FILE" ]; then
  PG_PASS="$(gen_hex 16)"
  SESS_SECRET="$(gen_hex 32)"
  # The recovery key is normally created in the application. MONDOIR_CM_SERVER_RECOVERY_KEY=1
  # keeps it in this file instead, managed by the server.
  SERVER_KEY_LINE=""
  if [ "${MONDOIR_CM_SERVER_RECOVERY_KEY:-}" = 1 ]; then SERVER_KEY_LINE="MONDOIR_CM_BACKUP_PASSPHRASE=$(gen_hex 32)"$'\n'; fi
  umask 077
  cat > "$ENV_FILE" <<EOF
POSTGRES_PASSWORD=${PG_PASS}
SESSION_SECRET=${SESS_SECRET}
${SERVER_KEY_LINE}MONDOIR_CM_PORT=${MONDOIR_CM_PORT:-8080}
EOF
  chmod 600 "$ENV_FILE"
  chown_to_invoking_user "$ENV_FILE"
  echo "[init] Created ${ENV_FILE} with freshly generated secrets (mode 0600, owner ${TARGET_USER})."
  if [ -n "$SERVER_KEY_LINE" ]; then
    echo "[init] IMPORTANT: encrypted backups can only be opened with MONDOIR_CM_BACKUP_PASSPHRASE from that file. Save a copy away from this computer."
  else
    echo "[init] After signing in, create the backup recovery key and keep your own copy. Backups are blocked until then."
  fi
else
  validate_env_file "$ENV_FILE"
  chmod 600 "$ENV_FILE" 2>/dev/null || true
  chown_to_invoking_user "$ENV_FILE"
  echo "[init] Existing ${ENV_FILE} validated and preserved."
  if ! grep -qE '^(MONDOIR_CM|ATHAR)_BACKUP_PASSPHRASE=.{8,}' "$ENV_FILE"; then
    echo "[init] No recovery key is set in .env. Unless one is saved under Backups in the application, backups are blocked. See 'Backup recovery key' in USER-GUIDE.md."
    if grep -q '^BACKUP_ENCRYPTION_KEY=' "$ENV_FILE"; then
      echo "[init] BACKUP_ENCRYPTION_KEY in this file was written by an older wizard. The application has never used it." >&2
    fi
  fi
fi

echo "[init] Application media, documents, and backups are stored in the private Docker volume 'app_data' (UID/GID 1001, mode 0700)."
echo "[init] Next step: docker compose up -d --build"
