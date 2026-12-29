#!/usr/bin/env bash
# Builds the application and database images from this folder, pushes them to a
# registry and records their digests. Run it on the exact release source.
# Usage: container-images.sh <registry/name> <source-commit> <out-dir>
# Writes <out-dir>/images.json and <out-dir>/images.yml, a Compose override that
# runs those digests without building. Signing images.json is a separate step.
set -euo pipefail
cd "$(dirname "$0")/.."
name=${1:?registry and image name} commit=${2:?source commit} out=${3:?output folder}
[[ $name =~ ^[a-z0-9][a-z0-9.:-]*(/[a-z0-9._-]+)+$ ]] || { echo "Not a registry image name: $name" >&2; exit 2; }
[[ $commit =~ ^[a-f0-9]{40}$ ]] || { echo "Give the full source commit." >&2; exit 2; }
version=$(tr -d '[:space:]' < VERSION)
mkdir -p "$out"

publish() { # <dockerfile> <repository>
  docker build --pull -f "$1" -t "$2:$version" \
    --label "org.opencontainers.image.source=https://github.com/mondoir/art-collection-management" \
    --label "org.opencontainers.image.revision=$commit" \
    --label "org.opencontainers.image.version=$version" \
    --label "org.opencontainers.image.licenses=Elastic-2.0" . >&2
  docker push "$2:$version" >&2
  local digest
  digest=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$2:$version" | grep "^$2@sha256:" | head -n 1)
  [[ $digest =~ @sha256:[a-f0-9]{64}$ ]] || { echo "No digest for $2" >&2; exit 1; }
  printf %s "$digest"
}
app=$(publish deploy/Dockerfile "$name")
database=$(publish deploy/Postgres.Dockerfile "$name-postgres")

printf '{"version":"%s","commit":"%s","platform":"linux/amd64","app":"%s","database":"%s"}\n' \
  "$version" "$commit" "$app" "$database" > "$out/images.json"
cat > "$out/images.yml" <<YML
# Version $version. Runs the recorded images instead of building from source.
services:
  postgres:
    build: !reset null
    image: $database
    pull_policy: missing
  collection-manager:
    build: !reset null
    image: $app
    pull_policy: missing
YML
echo "Recorded $app and $database"
