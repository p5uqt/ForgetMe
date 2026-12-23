#!/usr/bin/env bash
# Run only when you choose to install system dependencies on an up-to-date Arch machine.
set -euo pipefail
cd "$(dirname "$0")/.."
sudo pacman -S --needed base-devel rust nodejs npm webkit2gtk-4.1 gtk3   librsvg xdg-utils libarchive ffmpeg poppler 7zip
npm ci
cargo fetch --locked --manifest-path src-tauri/Cargo.toml
