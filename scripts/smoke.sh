#!/usr/bin/env bash
set -eu
tmp=$(mktemp -d /tmp/forgetme-smoke-XXXXXXXX)
export XDG_CONFIG_HOME="$tmp/config" XDG_DATA_HOME="$tmp/data" XDG_CACHE_HOME="$tmp/cache"
timeout 9s bash scripts/run.sh
