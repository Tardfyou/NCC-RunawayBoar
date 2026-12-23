#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
for dir in .runtime .runtime/native-dsh .runtime/observatory; do
  [[ ! -L "$dir" ]] || exit 1
  mkdir -p "$dir"
  if [[ "$dir" != .runtime ]]; then
    [[ -O "$dir" && $(stat -c %a "$dir") == 700 ]] || { echo "需当前用户独占 $dir (700)"; exit 1; }
  fi
done
node --import tsx scripts/report-demo.ts prepare
for name in plan-demo.json report.json; do
  src=showcase-kit/presets/$name
  dst=.runtime/observatory/$name
  if [[ -e "$dst" || -L "$dst" ]]; then
    [[ ! -L "$dst" && -f "$dst" ]] || { echo "归档路径异常 $name"; exit 1; }
    cmp -s "$src" "$dst" || echo "保留已有归档 $name，预置文件仍在 showcase-kit/presets/"
  else
    install -m 600 "$src" "$dst"
  fi
done
