#!/usr/bin/env bash
# Known-vulnerability scan with a digest-pinned Trivy (0.77.0). The advisory
# database is downloaded on every run. Policy: SECURITY-SCANNING.md.
# Usage: scan-images.sh <report-dir> <image|dir:/path>...
set -euo pipefail
scanner=aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36
here=$(cd "$(dirname "$0")" && pwd)
out=$(mkdir -p "$1" && cd "$1" && pwd); shift
failed=0
for target in "$@"; do
  report=trivy-${target//[:\/]/-}.json
  if [[ $target == dir:* ]]; then
    kind=files
    docker run --rm -v "$(cd "${target#dir:}" && pwd):/scan:ro" "$scanner" \
      rootfs --quiet --scanners vuln --format json /scan >"$out/$report"
  else
    kind=image
    docker run --rm -v /var/run/docker.sock:/var/run/docker.sock "$scanner" \
      image --quiet --scanners vuln --format json "$target" >"$out/$report"
  fi
  python3 "$here/scan-gate.py" "$target" "$out/$report" "$here/scan-exceptions.json" "$kind" || failed=1
done
exit "$failed"
