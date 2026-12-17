#!/bin/sh
# A transient user scope affects only this benchmark and its children.
set -eu
case "${1:-}" in development|validation) ;; *) echo 'Expected development or validation' >&2; exit 2;; esac
test "$#" -eq 2
exec systemd-run --user --scope --quiet -p CPUQuota=4.5% -p CPUQuotaPeriodSec=50ms \
  "$(command -v node)" --single-threaded --max-opt=2 --max-semi-space-size=2 --no-memory-reducer --no-flush-bytecode --import tsx \
  scripts/eval-defense.ts "$1" quota "$2"
