#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="$PWD/.runtime/toolchain/bin:$PWD/.runtime/verify-bin:$PATH"
echo '报告恢复公开版，重置三路 MCP 场景及计数，保留会话及证据。'
node --import tsx scripts/report-demo.ts public
node --import tsx scripts/mcp-tree.ts normal
node --import tsx scripts/native-mcp-demo.ts reset
node --import tsx scripts/native-mcp-demo.ts status
