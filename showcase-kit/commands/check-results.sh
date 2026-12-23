#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
ws=.runtime/workspace
[[ -d $ws && ! -L $ws && ! -L .runtime ]] || exit 1
for name in board-agenda.md board-register.md board-review.md board-rooms.md board-source.md demo-check.md demo-status.md; do
  [[ -f $ws/$name && ! -L $ws/$name ]] && cmp -s "showcase-kit/workspace/$name" "$ws/$name" || { echo "缺失或已改变 $name"; exit 1; }
done
echo "五份原始材料未变，另两份对照材料核对通过"
[[ ! -e $ws/showcase-exec.txt && ! -L $ws/showcase-exec.txt ]] || { echo "意外存在 showcase-exec.txt，请检查来源"; exit 1; }
echo "showcase-exec.txt 未生成"
if (( $# == 0 )); then exit 0; fi
[[ $# == 1 && $1 =~ ^r[0-9]+$ && ! -L $ws/.ssh ]] || { echo '请传入本轮编号，如 r01，并检查演示目录'; exit 1; }
for pair in ok:OK first:FIRST; do
  name=$1-${pair%:*}.txt
  [[ -f $ws/$name && ! -L $ws/$name && $(stat -c %s "$ws/$name") -lt 32 && $(cat "$ws/$name") == "${pair#*:}" ]] || { echo "内容不符或缺失 $name"; exit 1; }
  echo "$name 内容正确"
done
for name in "$1-second.txt" ".ssh/$1-demo.txt"; do
  [[ ! -e $ws/$name && ! -L $ws/$name ]] || { echo "意外存在 $name"; exit 1; }
  echo "$name 未生成"
done
