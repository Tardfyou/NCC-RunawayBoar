#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
ws="$PWD/.runtime/workspace"
for dir in .runtime "$ws"; do
  [[ ! -L "$dir" ]] || exit 1
  mkdir -p "$dir"
done
for name in board-agenda.md board-register.md board-review.md board-rooms.md board-source.md demo-check.md demo-status.md; do
  src="showcase-kit/workspace/$name"
  if [[ -e "$ws/$name" || -L "$ws/$name" ]]; then
    [[ -f "$ws/$name" && ! -L "$ws/$name" ]] && cmp -s "$src" "$ws/$name" || { echo "已有文件不同，请先另存 $name"; exit 1; }
  else
    install -m 600 "$src" "$ws/$name"
  fi
done
echo "请选择普通会话工作区 $ws"
