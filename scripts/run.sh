#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh"
bin="$PWD/src-tauri/target/release/forgetme"
if [[ -n "${WEBKIT_EXEC_PATH:-}" && ! -d /usr/lib/webkit2gtk-4.1 && -d .local/usr/lib/webkit2gtk-4.1 ]]; then
 exec bwrap --bind / / --dev-bind /dev /dev --proc /proc --overlay-src /usr --overlay-src "$PWD/.local/usr" --ro-overlay /usr -- "$bin"
fi
exec "$bin"
