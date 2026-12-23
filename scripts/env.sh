#!/usr/bin/env bash
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ -d "$PWD/.local/usr/lib/webkit2gtk-4.1" && ! -d /usr/lib/webkit2gtk-4.1 ]]; then
  export PKG_CONFIG_PATH="$PWD/.local/usr/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
  export LD_LIBRARY_PATH="$PWD/.local/usr/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  export LIBRARY_PATH="$PWD/.local/usr/lib${LIBRARY_PATH:+:$LIBRARY_PATH}"
  export WEBKIT_EXEC_PATH="$PWD/.local/usr/lib/webkit2gtk-4.1"
  export PATH="$PWD/.local/usr/bin:$PATH"
fi
