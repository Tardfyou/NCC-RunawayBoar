#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
export PATH="$PWD/.runtime/toolchain/bin:$PWD/.runtime/verify-bin:$PATH"
if [[ -x .runtime/n14-venv/bin/python && -f .runtime/n14/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf ]]; then
  export N14_PYTHON="$PWD/.runtime/n14-venv/bin/python"
  export N14_GGUF="$PWD/.runtime/n14/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf"
elif [[ -x .codex-work/n14-venv/bin/python && -f showcase-kit/models/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf ]]; then
  export N14_PYTHON="$PWD/.codex-work/n14-venv/bin/python"
  export N14_GGUF="$PWD/showcase-kit/models/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf"
fi
showcase-kit/commands/prepare-workspace.sh
showcase-kit/commands/setup-native-state.sh
node --import tsx showcase-kit/commands/prepare-policy.mjs
showcase-kit/commands/check-environment.sh
exec python3 -u showcase-kit/commands/services.py
