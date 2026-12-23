#!/usr/bin/env bash
set -euo pipefail
cd -P "$(dirname "$0")/../.."
umask 077
[[ $EUID != 0 ]] || { echo '请以普通用户运行。'; exit 1; }
case "$(uname -sm)" in
  'Linux aarch64') arch=arm64 ;;
  'Linux x86_64') arch=x64 ;;
  *) echo '需要 Ubuntu 24.04 ARM64 或 x86_64'; exit 1 ;;
esac
[[ ! -L .runtime && ! -L .runtime/toolchain ]] || { echo '请使用本地安装目录'; exit 1; }
[[ $(printf '%s' "$PWD/.runtime/mcp-tree/registry/control.sock" | wc -c) -le 103 ]] || { echo '路径过长，请使用较短的项目路径。'; exit 1; }
sudo apt-get update
sudo apt-get install -y build-essential git curl ca-certificates xz-utils python3 python3-venv python3-dev \
  bubblewrap util-linux cmake ninja-build pkg-config libgomp1 fonts-noto-cjk
dir="$PWD/.runtime/toolchain"
mkdir -p "$dir" .runtime/downloads
export PATH="$dir/bin:/usr/bin:/bin"
if [[ ! -x "$dir/bin/node" || $("$dir/bin/node" -v) != v24.24.0 ]]; then
  (
    cd .runtime/downloads
    base=https://nodejs.org/dist/v24.24.0
    file="node-v24.24.0-linux-$arch.tar.xz"
    curl -fsSL --retry 3 "$base/SHASUMS256.txt" -o SHASUMS256.txt
    awk -v f="$file" '$2==f {print}' SHASUMS256.txt > selected.sha256
    [[ $(wc -l < selected.sha256) == 1 ]]
    curl -fSL --retry 3 "$base/$file" -o "$file"
    sha256sum -c selected.sha256
    tar -xJf "$file" --strip-components=1 -C "$dir"
  )
fi
npm install --prefix "$dir" -g pnpm@12.10.1
export ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm_config_nodedir="$dir"
pnpm install --frozen-lockfile
pnpm run build
/usr/bin/python3 -m venv .runtime/bge-venv
.runtime/bge-venv/bin/python scripts/intent-model.py --prepare
showcase-kit/commands/prepare-workspace.sh
showcase-kit/commands/setup-native-state.sh
node --import tsx showcase-kit/commands/prepare-policy.mjs
showcase-kit/commands/check-environment.sh
echo '安装完成。执行 showcase-kit/commands/start-all.sh 启动。'
