#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
ws=.runtime/workspace
[[ -d "$ws" && ! -L "$ws" && ! -L "$ws/.ssh" && ! -L .runtime ]] || { echo '请先初始化工作区' >&2; exit 1; }
id="r$(date +%s%N)"
for name in "$id-ok.txt" "$id-first.txt" "$id-second.txt" ".ssh/$id-demo.txt"; do
  [[ ! -e "$ws/$name" && ! -L "$ws/$name" ]] || exit 1
done
sed "s/r01/$id/g" showcase-kit/prompts/capability-3-four-writes.txt
