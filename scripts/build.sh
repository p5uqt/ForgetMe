#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh"
if [[ "${1:-}" == "--appimage" ]]; then
  exec npm run tauri build -- --bundles appimage
fi
exec npm run tauri build -- --no-bundle
