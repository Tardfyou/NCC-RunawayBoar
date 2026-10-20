#!/bin/bash
set -euo pipefail
# Run on the Mac. Keep this window open; Ctrl+C stops only the tunnel started here.
OBS_SSH_TARGET="${NCC_SSH_TARGET:-yichengzhi@222.20.126.222}"
OBS_URL='http://127.0.0.1:14173'
OBS_PID=''
cleanup() {
  if [[ -n "$OBS_PID" ]]; then kill "$OBS_PID" 2>/dev/null || true; wait "$OBS_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 0' INT TERM
healthy() { curl --noproxy '*' --fail --silent --max-time 3 "$OBS_URL/healthz" | /usr/bin/grep -q '"service":"ncc-observatory"'; }
if healthy; then
  echo "已有可用转发：$OBS_URL"
  open "$OBS_URL"
  exit 0
fi
if lsof -nP -iTCP:14173 -sTCP:LISTEN >/dev/null 2>&1; then
  echo '本机 14173 已被占用，但没有返回观测台健康状态。请关闭对应旧转发后重试：'
  lsof -nP -iTCP:14173 -sTCP:LISTEN
  exit 1
fi
OBS_OPENED=0
while true; do
  echo "连接 $OBS_SSH_TARGET → $OBS_URL（保持窗口打开，Ctrl+C 退出）"
  ssh -NT -o ExitOnForwardFailure=yes -o ConnectTimeout=10 \
    -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -L 127.0.0.1:14173:127.0.0.1:4173 "$OBS_SSH_TARGET" &
  OBS_PID=$!
  OBS_RETRIES=0
  while kill -0 "$OBS_PID" 2>/dev/null; do
    if healthy; then
      if [[ "$OBS_OPENED" -eq 0 ]]; then open "$OBS_URL"; OBS_OPENED=1; fi
      echo "观测台可访问：$OBS_URL"
      wait "$OBS_PID" || true
      break
    fi
    OBS_RETRIES=$((OBS_RETRIES + 1))
    if [[ "$OBS_RETRIES" -eq 10 ]]; then echo 'SSH 正在连接或等待认证；尚未收到观测台健康响应。'; fi
    sleep 2
  done
  wait "$OBS_PID" 2>/dev/null || true
  OBS_PID=''
  echo '连接已断开，3 秒后重连；Ctrl+C 停止。'
  sleep 3
done
