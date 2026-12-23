#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="$PWD/.runtime/toolchain/bin:$PWD/.runtime/verify-bin:$PATH"
[[ $# -eq 1 ]] || { echo '请指定 status、reset 或一个场景名'; exit 1; }
exec node --import tsx scripts/native-mcp-demo.ts "$1"
