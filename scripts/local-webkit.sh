#!/usr/bin/env bash
set -euo pipefail
mkdir -p .local
cd .local
{ pacman -Sp --print-format '%f %h' webkit2gtk-4.1; pacman -Sddp --print-format '%f %h' libjxl; } | while read -r name checksum; do
  if ! echo "$checksum  $name" | sha256sum -c --status; then
    curl --retry 2 -fsSL "https://geo.mirror.pkgbuild.com/extra/os/x86_64/$name" -o "$name" || curl -fsSL "https://archive.archlinux.org/packages/${name:0:1}/${name%-*-*-*}/$name" -o "$name"
  fi
  echo "$checksum  $name" | sha256sum -c -
  bsdtar -xf "$name" usr
done
sed -i "s|^prefix=/usr|prefix=$PWD/usr|" usr/lib/pkgconfig/*.pc
