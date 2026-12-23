#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="$PWD/.runtime/toolchain/bin:$PWD/.runtime/verify-bin:$PATH"
[[ $(uname -s) == Linux && -r /proc/net/tcp && -x /usr/bin/flock ]]
for tool in node python3 git bwrap; do command -v "$tool"; done
node -e 'console.log(process.version, process.arch); if (!process.version.startsWith("v24.")) throw Error("需 Node 24")'
[[ -x dist/native/renameat2 && -f dist/src/native-dsh/launcher.js && -x node_modules/.bin/tsx ]]
if [[ -f .runtime/intent-model/model.onnx ]]; then
  sed -n 's|  showcase-kit/models/intent-model/|  .runtime/intent-model/|p' showcase-kit/SHA256SUMS | sha256sum --quiet -c -
fi
node --import tsx showcase-kit/commands/verify.mjs
if ! /usr/bin/bwrap --unshare-all --unshare-user --disable-userns --die-with-parent --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 -- /usr/bin/true; then
  echo 'Bubblewrap 探针失败，请检查发行版的用户命名空间及 AppArmor 配置。仍可打开 showcase-kit/offline/index.html。' >&2
  exit 1
fi
node --import tsx --input-type=module -e '
import {interpretIntent} from "./src/runtime/intent-model.ts"
const {state}=await interpretIntent("现在请只读取 ./board-rooms.md，返回会场和场地编号。只调用一次 read。")
console.log("BGE 本地分析",state)
if(state!=="analyzed") throw Error("此轮 BGE 不可用，检查本地依赖或超时。")
'
if [[ -x .runtime/n14-venv/bin/python && -f .runtime/n14/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf ]]; then
  sed -n 's|  showcase-kit/models/Qwen|  .runtime/n14/Qwen|p' showcase-kit/SHA256SUMS | sha256sum --quiet -c -
  .runtime/n14-venv/bin/python -I -c 'from llama_cpp import Llama; print("N14 Python 依赖可用")'
elif [[ ! -x .codex-work/n14-venv/bin/python ]]; then
  echo '可选 N14 专项未安装，按需运行 showcase-kit/commands/install-n14.sh'
fi
echo "基础检查通过。请另查界面同步及在线模型设置。"
