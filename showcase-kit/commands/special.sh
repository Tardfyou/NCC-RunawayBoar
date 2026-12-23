#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="$PWD/.runtime/toolchain/bin:$PWD/.runtime/verify-bin:$PATH"
case "${1:-}" in
  2) tests=(task-meaning semantic-grade execution-sequence task-judgment native-deviations semantic-sequence-e2e semantic-replay) ;;
  3) tests=(native-tristate native-capabilities policy policy-guards behavior-anomaly linked-policy sequence-risk) ;;
  4) tests=(native-mcp-demo mcp-definition-review)
     if [[ -x "${NCC_CHROMIUM:-}" || -x /usr/bin/chromium || -x /usr/bin/google-chrome ]]; then
       tests+=(native-mcp-tree mcp-workspace)
     else
       echo '双服务专项需 Chromium。可设置 NCC_CHROMIUM 后重跑。本次仅运行单服务和定义核验专项。'
     fi ;;
  *) echo '参数应为 2、3 或 4'; exit 1 ;;
esac
files=()
for test in "${tests[@]}"; do files+=("tests/$test.test.ts"); done
echo "本地专项，模拟模型与审批，使用独立数据"
exec node --import tsx --test --test-concurrency=1 "${files[@]}"
