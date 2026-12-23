#!/usr/bin/env bash
set -euo pipefail
cd -P "$(dirname "$0")/../.."
umask 077
[[ $EUID != 0 && ! -L .runtime && ! -L .runtime/n14 && ! -L .runtime/n14-venv ]] || { echo '请用普通用户和本地目录安装'; exit 1; }
file=Qwen2.5-0.5B-Instruct-Q4_K_M.gguf
url=https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/41ba88dbac95fed2528c92514c131d73eb5a174b
digest=$(awk -v f="showcase-kit/models/$file" '$2==f {print $1}' showcase-kit/SHA256SUMS)
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
mkdir -p .runtime/n14
if [[ ! -f ".runtime/n14/$file" ]]; then
  curl -fSL --retry 3 "$url/$file" -o ".runtime/n14/$file.part"
  echo "$digest  .runtime/n14/$file.part" | sha256sum -c -
  mv ".runtime/n14/$file.part" ".runtime/n14/$file"
fi
echo "$digest  .runtime/n14/$file" | sha256sum -c -
/usr/bin/python3 -m venv .runtime/n14-venv
CMAKE_BUILD_PARALLEL_LEVEL=2 CMAKE_ARGS="-DGGML_NATIVE=OFF" .runtime/n14-venv/bin/python -m pip install llama-cpp-python==0.3.16
.runtime/n14-venv/bin/python -I -c 'from llama_cpp import Llama'
echo 'N14 安装完成，重启演示服务后可在 4173 进行词元验证。'
