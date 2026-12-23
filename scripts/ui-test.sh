#!/usr/bin/env bash
set -eu
source "$(dirname "$0")/env.sh"
node tests/ui.mjs
