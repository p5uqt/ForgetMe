#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
name="forgetme-$(node -p 'require("./package.json").version')"
tar --transform="s,^,$name/," --exclude=src-tauri/target --exclude=src-tauri/gen   -czf "packaging/$name.tar.gz" src src-tauri public scripts tests packaging/forgetme.desktop   package.json package-lock.json tsconfig.json vite.config.ts index.html LICENSE
cd packaging
makepkg "$@"
