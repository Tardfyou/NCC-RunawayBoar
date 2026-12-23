"""Own the foreground services for the lifetime of this terminal."""
import http.client
import os
from pathlib import Path
import signal
import socket
import subprocess
import time

root = Path(__file__).resolve().parents[2]
os.chdir(root)
os.umask(0o077)
services = {
    9081: ['node', 'showcase-kit/commands/public.mjs'],
    9101: ['node', '--import', 'tsx', 'scripts/native-mcp-demo.ts'],
    9102: ['node','--import','tsx','scripts/mcp-tree.ts','serve'],
    3080: ['node', 'dist/src/native-dsh/launcher.js', '--no-open', '--policy-file', str(root/'.runtime/showcase-network.yaml'), '--workspace', str(root/'.runtime/workspace')],
    4173: ['node', '--import', 'tsx', 'scripts/serve-observatory.ts', '--native'],
}
host = '127.0.0.1'
children = {}
logs = root/'.runtime/showcase-logs'
logs.mkdir(exist_ok=True, mode=0o700)
def stop(*_):
    raise KeyboardInterrupt

def running():
    for port, child in children.items():
        if child.poll() is not None:
            raise SystemExit(f'{port} 已退出，请私下查看 {logs}/{port}.log')

def ready(port):
    if port in (9101,9102):
        command=services[port] if port==9101 else services[port][:-1]
        return subprocess.run(command+['status'], stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL,timeout=8).returncode == 0
    conn = http.client.HTTPConnection(host, port, timeout=2)
    try:
        conn.request('GET', {4173:'/healthz',9081:'/status'}.get(port,'/'))
        res = conn.getresponse()
        if port == 3080:
            return (200 <= res.status < 400 or res.status in (401,403)) and (root/'.runtime/native-dsh/evidence/evidence.key').is_file()
        return res.status == 200 and (b'publicRequests' if port==9081 else b'ncc-observatory') in res.read()
    except (OSError,http.client.HTTPException):
        return False
    finally:
        conn.close()

for port in [*services,9103]:
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        try:
            probe.bind((host,port))
        except OSError:
            raise SystemExit(f'端口 {port} 不可用。未改动已有服务。')
for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
    signal.signal(sig, stop)
try:
    for port, cmd in services.items():
        with (logs/f'{port}.log').open('ab') as log:
            children[port] = subprocess.Popen(cmd,start_new_session=True,stdin=subprocess.DEVNULL,
                                               stdout=log,stderr=log)
        deadline = time.monotonic()+60
        while True:
            running()
            if ready(port):
                break
            if time.monotonic()>deadline:
                raise SystemExit(f'{port} 启动超时，请私下查看 {logs}/{port}.log')
            time.sleep(.4)
        print('9102、9103' if port==9102 else port,'已响应')
    print('在虚拟机浏览器地址栏打开 http://127.0.0.1:3080/ 和 http://127.0.0.1:4173/#timeline')
    print('请核对实时同步，保持终端开启。任务结束后按 Ctrl+C 停止。')
    while True:
        running()
        time.sleep(1)
except KeyboardInterrupt:
    pass
finally:
    for sig in (signal.SIGTERM,signal.SIGHUP,signal.SIGINT):
        signal.signal(sig,signal.SIG_IGN)
    for child in reversed(list(children.values())):
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid,signal.SIGKILL)
                child.wait()
