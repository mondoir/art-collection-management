#!/usr/bin/env bash
# Run only from an independently verified operator bundle outside the application.
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
[[ $EUID == 0 && ${1:-} == --confirmed-idle ]] || { echo 'Requires operator confirmation that no update or recovery is running.' >&2; exit 1; }
unit=mondoir-updater.service
label=com.mondoir.collection-manager.updater
lib=/usr/local/libexec
# Never install privileged code from an application-controlled checkout.
check() {
  local f=$1 owner mode
  [[ ! -L $f && -e $f ]] || { echo "Unsafe or missing operator path: $f" >&2; exit 1; }
  if [[ $(uname -s) == Darwin ]]; then
    owner=$(stat -f %u "$f"); mode=$(stat -f %Lp "$f")
  else
    owner=$(stat -c %u "$f"); mode=$(stat -c %a "$f")
  fi
  [[ $owner == 0 ]] && (( (8#$mode & 022) == 0 )) || { echo "Untrusted owner or mode: $f" >&2; exit 1; }
}
for parent in / /usr /usr/local "$lib" "$lib/mondoir-v7"; do check "$parent"; done
[[ -f $lib/mondoir-v7 && -x $lib/mondoir-v7 ]]
replace() {
  local src=$1 dest=$2
  check "$src"; check "${dest%/*}"
  [[ -f $src && ! -L $dest && ! -d $dest ]]
  tmp=$(mktemp "${dest%/*}/.mondoir.XXXXXXXX")
  trap 'rm -f "$tmp"' EXIT
  install -m 0644 "$src" "$tmp"
  mv -f "$tmp" "$dest"
  trap - EXIT
}
case $(uname -s) in
  Linux)
    for parent in /etc /etc/systemd /etc/systemd/system; do check "$parent"; done
    state=$(systemctl show -p LoadState --value "$unit")
    if [[ $state != not-found ]]; then
      systemctl disable --now "$unit"
      [[ $(systemctl show -p ActiveState --value "$unit") == inactive ]]
    fi
    replace "$lib/$unit" "/etc/systemd/system/$unit"
    systemctl daemon-reload
    [[ $(systemctl show -p ActiveState --value "$unit") == inactive ]]
    [[ $(systemctl show -p UnitFileState --value "$unit") == static ]]
    [[ $(systemctl show -p FragmentPath --value "$unit") == /etc/systemd/system/$unit ]]
    [[ -z $(systemctl show -p DropInPaths --value "$unit") ]]
    ;;
  Darwin)
    [[ ${SUDO_UID:-} =~ ^[1-9][0-9]*$ ]] || { echo 'Invoke from the installing account via sudo.' >&2; exit 1; }
    domain="gui/$SUDO_UID"
    launchctl print "$domain" >/dev/null
    launchctl disable "$domain/$label"
    if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
    if launchctl print "$domain/$label" >/dev/null 2>&1; then echo 'Old agent still loaded' >&2; exit 1; fi
    check /Library
    daemon=/Library/LaunchDaemons/com.mondoir.collection-manager.verifier.plist
    replace "$lib/$label.plist" "$daemon"
    launchctl bootstrap system "$daemon"
    launchctl print system/com.mondoir.collection-manager.verifier >/dev/null
    ;;
  *) echo 'Unsupported service manager' >&2; exit 1 ;;
esac
echo 'Retired old service. Replacement has no timer or startup action.'
