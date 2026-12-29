#!/bin/sh
# Retired entry point. Never inspect shared paths, load .env, or dispatch requests.
echo 'Legacy host updater retired. Stop the old service and follow HOST-UPDATER.md. Unattended updates are disabled.' >&2
exit 78
