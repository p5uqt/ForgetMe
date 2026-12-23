#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh"
if [[ -d .local/usr/lib/webkit2gtk-4.1 && ! -d /usr/lib/webkit2gtk-4.1 ]]; then
  exec bwrap --bind / / --dev-bind /dev /dev --proc /proc --overlay-src /usr --overlay-src "$PWD/.local/usr" --ro-overlay /usr -- npm run tauri dev
fi
exec npm run tauri dev
