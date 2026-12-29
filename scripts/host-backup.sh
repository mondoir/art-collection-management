#!/usr/bin/env bash
# Encrypted copy of a whole installation of any size, for storage away from this
# computer: database, files and settings that belong together. Linux only.
# Needs Docker, gpg and permission to use Docker. Procedure: OPERATOR-RECOVERY.md.
#
#   host-backup.sh create <project> <settings-file> <target-folder> <passphrase-file>
#   host-backup.sh create-legacy-drained <project> <settings-file> <target-folder> <passphrase-file>
#   host-backup.sh verify <copy> <passphrase-file>
#   host-backup.sh restore <copy> <passphrase-file>     in a fresh source folder
set -euo pipefail
umask 077

fail() { printf '\nStopped: %s\n' "$1" >&2; exit 1; }
usage() { sed -n '6,9s/^#   //p' "$0" >&2; exit 2; }
step() { printf '%s  %s\n' "$(date -u +%H:%M:%S)" "$1"; }
PARTS="database.dump.gpg files.tar.gpg files.sha256.gpg settings.env.gpg"
MIN_PASSPHRASE=20

command -v gpg >/dev/null || fail "gpg is not installed."
work=$(mktemp -d)
app=""
finish() {
  code=$?
  trap - EXIT
  if [ -n "$app" ]; then
    docker start "$app" >/dev/null || { echo "The application did not start again. Run: docker start $app" >&2; code=1; }
  fi
  [ -z "${unfinished:-}" ] || echo "The restore is incomplete. Correct the cause, remove only this new attempt with 'docker compose down -v && rm .env', then repeat." >&2
  [ -z "${partial:-}" ] || rm -rf "$partial"
  gpgconf --homedir "$work" --kill all 2>/dev/null || true
  rm -rf "$work"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT TERM

use_passphrase() {
  [ -r "$1" ] || fail "the passphrase file cannot be read."
  [ "$(head -n 1 "$1" | tr -d '\r\n' | wc -c)" -ge "$MIN_PASSPHRASE" ] || fail "the passphrase needs at least $MIN_PASSPHRASE characters on the first line of the file."
  passphrase=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
}
crypt() { gpg --homedir "$work" --batch --quiet --no-tty --pinentry-mode loopback --passphrase-file "$passphrase" "$@"; }
# Images do not get smaller, so nothing is compressed twice.
encrypt() { crypt --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 --s2k-count 65011712 --compress-algo none --output "$1"; }
decrypt() { crypt --decrypt "$1"; }
only() { sed -n "s/^$1=//p" "$work/manifest"; }

container() {
  id=$(docker ps -q --no-trunc --filter "label=com.docker.compose.project=$1" --filter "label=com.docker.compose.service=$2")
  [[ $id =~ ^[0-9a-f]{64}$ ]] || fail "expected exactly one running $2 container in project $1."
  printf %s "$id"
}
sql() { docker exec "$db" psql -XAtq -v ON_ERROR_STOP=1 -U mondoir -d mondoir_cm -c "$1"; }

create() {
  project=$1 settings=$2 target=$3
  use_passphrase "$4"
  grep -qs '^POSTGRES_PASSWORD=.' "$settings" || fail "$settings is not the settings file of an installation."
  [ -d "$target" ] || fail "the folder $target does not exist."
  source_app=$(container "$project" collection-manager)
  db=$(container "$project" postgres)
  image=$(docker inspect -f '{{.Image}}' "$source_app")
  volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Name}}{{end}}{{end}}' "$source_app")
  [ -n "$volume" ] || fail "the files of the application are not in a Docker volume."
  version=$(docker exec "$source_app" cat /app/VERSION)
  id=mondoir-$project-$(date -u +%Y%m%dT%H%M%SZ)
  copy=$target/$id
  [ ! -e "$copy" ] || fail "$copy exists."
  partial=$copy.partial
  mkdir "$partial"
  reader() { docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --user 1001:1001 -v "$volume:/data:ro" --entrypoint sh "$image" -ec "cd /data; $1"; }

  # Nothing may write between the copy of the database and the copy of the files.
  idle="select phase from collection_maintenance where id=1"
  if [[ ${5:-} == legacy-drained ]]; then
    [[ $version =~ ^1\.0\.7[1-8]$ ]] || fail "not a supported historical version."
    # Both indicators must be absent. A newer or partially migrated schema
    # must never be treated as an offline pre-barrier database.
    idle="select 'idle' where to_regclass('public.collection_maintenance') is null and not exists (select 1 from _mondoir_migrations where filename='0014_collection_maintenance.sql')"
  fi
  [ "$(sql "$idle")" = idle ] || fail "a restore or an upgrade is not finished. Finish it first."
  step "The application stops. People cannot work until it is started again."
  began=$(date +%s)
  app=$source_app
  docker stop "$app" >/dev/null
  [ "$(sql "$idle")" = idle ] || fail "a restore was interrupted. Start the application and let it finish."
  [ "$(sql "select count(*) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and backend_type='client backend'")" = 0 ] || fail "another program uses the database."
  taken=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  step "Database"
  docker exec "$db" pg_dump -U mondoir -d mondoir_cm -Fc | encrypt "$partial/database.dump.gpg"
  records=$(sql "select (select count(*) from artworks)||' works, '||(select count(*) from media_assets)||' images, '||(select count(*) from document_assets)||' documents, '||(select count(*) from audit_logs)||' audit events'")
  step "Files"
  reader 'find . -type f -print0 | sort -z | xargs -0 -r sha256sum' >"$work/files"
  encrypt "$partial/files.sha256.gpg" <"$work/files"
  reader 'tar -cf - .' | encrypt "$partial/files.tar.gpg"
  encrypt "$partial/settings.env.gpg" <"$settings"
  docker start "$app" >/dev/null
  app=""
  pause=$(($(date +%s) - began))
  step "The application was stopped for $pause seconds and is starting."
  {
    printf 'format=1\nid=%s\nversion=%s\ntaken=%s\nrecords=%s\nfiles=%s\n' "$id" "$version" "$taken" "$records" "$(wc -l <"$work/files")"
    (cd "$partial" && for part in $PARTS; do printf 'sha256 %s\n' "$(sha256sum "$part")"; done)
  } | encrypt "$partial/manifest.gpg"
  sync -f "$partial"
  mv "$partial" "$copy"
  partial=""
  printf '\nCopy: %s\nTaken: %s, version %s\nContains: %s, %s files\nSize: %s\nCheck it with: %s verify %s <passphrase-file>\n' "$copy" "$taken" "$version" "$records" "$(wc -l <"$work/files")" "$(du -sh "$copy" | cut -f1)" "$0" "$copy"
}

check() {
  copy=$1
  use_passphrase "$2"
  [ -f "$copy/manifest.gpg" ] || fail "$copy is not a finished copy."
  decrypt "$copy/manifest.gpg" >"$work/manifest" 2>"$work/error" || fail "the copy cannot be opened. The passphrase is wrong or manifest.gpg is damaged."
  [ "$(only format)" = 1 ] || fail "this copy was made by a newer version of this script."
  sed -n 's/^sha256 //p' "$work/manifest" >"$work/sums"
  [ "$(awk '{print $2}' "$work/sums" | tr '\n' ' ')" = "$PARTS " ] || fail "the list of parts is incomplete."
  (cd "$copy" && sha256sum --status -c "$work/sums") || fail "a part of the copy is missing or damaged. Use another copy."
}

verify() {
  check "$@"
  # Every byte is decrypted. gpg refuses changed or shortened data.
  for part in $PARTS; do decrypt "$copy/$part" >/dev/null 2>&1 || fail "$part cannot be decrypted."; done
  found=$(decrypt "$copy/files.tar.gpg" | tar -tf - | awk '!/\/$/{n++} END{print n+0}')
  [ "$found" = "$(only files)" ] || fail "the copy has $found files instead of $(only files)."
  printf 'Complete and readable: %s\nTaken: %s, version %s\nContains: %s, %s files\nThis is not a restore test.\n' "$(only id)" "$(only taken)" "$(only version)" "$(only records)" "$found"
}

restore() {
  for file in VERSION docker-compose.yml install.sh; do [ -f "$file" ] || fail "run this in the source folder of the application."; done
  [ ! -e .env ] || fail "this folder already has an installation (.env). Restore only into a new one."
  step "Checking the copy"
  check "$@"
  [ "$(only version)" = "$(cat VERSION)" ] || fail "the copy is from version $(only version) and this folder is version $(cat VERSION). Use the source of version $(only version)."
  decrypt "$copy/settings.env.gpg" >"$work/env"
  install -m 600 "$work/env" .env
  # The settings of the original decide, not variables of this shell.
  unset MONDOIR_CM_PORT POSTGRES_PASSWORD SESSION_SECRET DEFAULT_CURRENCY DEFAULT_LANGUAGE
  if [ -n "$(docker compose ps -aq)" ] || docker volume ls -q --filter "label=com.docker.compose.project=$(docker compose config | sed -n 's/^name: //p')" | grep -q .; then
    rm .env
    fail "Docker already has containers or volumes of this project. Nothing was changed."
  fi
  unfinished=1
  step "Building"
  docker compose build --quiet
  step "Database"
  docker compose up -d --wait postgres >/dev/null 2>&1
  decrypt "$copy/database.dump.gpg" | docker compose exec -T postgres pg_restore --single-transaction --exit-on-error -U mondoir -d mondoir_cm
  step "Files"
  decrypt "$copy/files.tar.gpg" | docker compose run --rm --no-deps -T collection-manager tar -xf - -C /app/data
  decrypt "$copy/files.sha256.gpg" >"$work/files"
  docker compose run --rm --no-deps -T collection-manager sh -ec 'cd /app/data; cat >/tmp/files; if [ -s /tmp/files ]; then sha256sum -s -c /tmp/files; fi; test "$(find . -type f | wc -l)" = "$(wc -l </tmp/files)"' <"$work/files"
  sync
  step "Every file has its original SHA-256. Starting."
  ./install.sh
  unfinished=""
  printf '\nRestored: %s, %s files.\nEverything entered after %s is not in this copy.\n' "$(only records)" "$(only files)" "$(only taken)"
}

case "${1:-}-$#" in
  create-legacy-drained-5) create "$2" "$3" "$4" "$5" legacy-drained ;;
  create-5) create "$2" "$3" "$4" "$5" ;;
  verify-3) verify "$2" "$3" ;;
  restore-3) restore "$2" "$3" ;;
  *) usage ;;
esac
