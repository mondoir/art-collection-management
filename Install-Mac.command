#!/usr/bin/env bash
# The graphical wizard needs Node.js 20 or later. Everything else works without it.
cd "$(dirname "$0")" || exit 1
if node -e 'process.exit(parseInt(process.versions.node) >= 20 ? 0 : 1)' >/dev/null 2>&1; then
  node scripts/gui-installer.mjs
else
  bash ./install.sh
fi
status=$?
if [ -t 0 ]; then
  echo
  read -r -p "Press Enter to close this window. Save your setup token first." _
fi
exit "$status"
