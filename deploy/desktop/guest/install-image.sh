#!/usr/bin/env bash
set -euo pipefail
umask 0077
[ "$(id -u)" -eq 0 ] && [ "$(hostname)" = ncc-desktop-image-builder ] && [ -f /run/ncc-desktop-image-build ] || { echo 'Only the fresh isolated image builder is supported.' >&2; exit 1; }
[ ! -e /opt/ncc/app ] && [ ! -e /var/lib/ncc-access ] || { echo 'Refusing to replace an existing installation or evidence store.' >&2; exit 1; }
[ $# -eq 3 ] || { echo 'Expected source archive, runtime archive and build metadata.' >&2; exit 1; }
source_archive=$(realpath -e -- "$1")
runtime_archive=$(realpath -e -- "$2")
build_metadata=$(realpath -e -- "$3")
python3 - "$source_archive" "$runtime_archive" "$build_metadata" <<'PY'
import sys,json,hashlib
from pathlib import Path
source,runtime,metadata=map(Path,sys.argv[1:])
m=json.loads(metadata.read_text())
for p,k in [(source,'sourceArchiveSha256'),(runtime,'runtimeArchiveSha256')]:
 if hashlib.sha256(p.read_bytes()).hexdigest()!=m[k]:raise SystemExit('Input archive digest mismatch')
PY
install -d -m 755 /opt/ncc/app /opt/ncc/runtime/bin /etc/ncc /srv/ncc-control
# Input archives are generated from the explicit build allowlist and verified above.
tar --same-permissions --no-same-owner -xzf "$source_archive" -C /opt/ncc/app
tar --same-permissions --no-same-owner -xzf "$runtime_archive" -C /opt/ncc/runtime/bin
chmod 755 /opt/ncc/runtime/bin/node /opt/ncc/runtime/bin/pnpm
export PATH="/opt/ncc/runtime/bin:$PATH"
[ "$(node -p 'process.arch')" = "$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["architecture"])' "$build_metadata")" ] || exit 1
cd /opt/ncc/app
pnpm install --prod --frozen-lockfile --store-dir /var/cache/ncc-image-build
node scripts/build-native-rename.mjs
chmod -R a+rX,go-w /opt/ncc/app /opt/ncc/runtime
systemd-sysusers deploy/strict/ncc-agent.sysusers
systemd-tmpfiles --create deploy/strict/ncc-agent.tmpfiles
getent passwd ncc-desktop >/dev/null || useradd --uid 1000 --create-home --shell /bin/bash ncc-desktop
cat > /srv/ncc-control/profile.json <<'JSON'
{
  "schemaVersion": 1,
  "stateDirectory": "/srv/ncc-control/state",
  "policyFile": "/opt/ncc/app/policies/default.yaml",
  "grant": { "cwd": "/srv/ncc/workspace", "permissions": {"read":true,"write":true,"exec":true,"transfer":true,"delegate":false}, "readRoots":["/srv/ncc/workspace"], "writeRoots":["/srv/ncc/workspace"], "repositories":[], "destinations":[] },
  "model": {"endpoint":"https://unconfigured.invalid/v1/chat/completions","provider":"unconfigured","model":"unconfigured","apiKeyFile":"/srv/ncc-control/model.key","allowSensitive":false,"maxOutputTokens":4096},
  "network": {"trustedOrigins":[],"maximumOrigins":[],"permitNewPublicDestinations":true},
  "isolationMode":"strict","requireImmovableWriteRoots":true,"isolatedShell":true,"documents":true,"memory":true,"maxModelRequests":32,"taskTimeoutMs":600000
}
JSON
chmod 644 /srv/ncc-control/profile.json
cat > /etc/ncc/service.json <<'JSON'
{"schemaVersion":1,"dataDirectory":"/var/lib/ncc-access","port":4180,"browserOrigins":[],"workspaces":[{"id":"default","label":"本机工作区","userId":"owner","models":[{"id":"default","label":"自选模型","profileFile":"/srv/ncc-control/profile.json","requireConfiguration":true,"configuration":{"publicHttps":true,"loopback":true}}]}]}
JSON
chmod 644 /etc/ncc/service.json
printf 'Import selected materials from the desktop application. Only this Linux workspace is exposed to Agent tools.\n' > /srv/ncc/workspace/README.md
chown ncc-agent:ncc-agent /srv/ncc/workspace/README.md
chmod 600 /srv/ncc/workspace/README.md
bash deploy/service/install.sh
systemctl stop ncc-access.service
install -d -m 755 /usr/local/libexec /var/lib/ncc-local
install -m 755 deploy/desktop/guest/ncc-local-control /usr/local/libexec/ncc-local-control
install -m 644 deploy/desktop/guest/ncc-local-init.service /etc/systemd/system/ncc-local-init.service
install -d -m 755 /etc/systemd/system/ncc-access.service.d
install -m 644 deploy/desktop/guest/ncc-access-local.conf /etc/systemd/system/ncc-access.service.d/local.conf
install -m 440 deploy/desktop/guest/ncc-desktop.sudoers /etc/sudoers.d/ncc-desktop-local
visudo -cf /etc/sudoers.d/ncc-desktop-local
cat > /etc/wsl.conf <<'WSL'
[boot]
systemd=true
[automount]
enabled=false
mountFsTab=false
[interop]
enabled=false
appendWindowsPath=false
[user]
default=ncc-desktop
WSL
chmod 644 /etc/wsl.conf
systemctl daemon-reload
systemctl enable ncc-local-init.service ncc-access.service
/usr/local/libexec/ncc-local-control init
/opt/ncc/app/deploy/service/task-control probe default default > /tmp/ncc-image-strict.json
python3 - /tmp/ncc-image-strict.json "$build_metadata" <<'PY'
import json,sys,subprocess
from pathlib import Path
r=json.loads(Path(sys.argv[1]).read_text());m=json.loads(Path(sys.argv[2]).read_text())
assert r['ready'] is True and len(r['checks'])==9 and all(c['status']=='pass' for c in r['checks'])
m['nodeVersion']=subprocess.check_output(['/opt/ncc/runtime/bin/node','--version'],text=True).strip();m['linuxBuilderStrict']=r;m['platformVerification']={'windowsWsl2':False,'macVz':False};m['factoryImageContainsUserCredentials']=False
Path('/etc/ncc/desktop-image.json').write_text(json.dumps(m,indent=2)+'\n')
PY
chmod 644 /etc/ncc/desktop-image.json
# The fresh service has not accepted any task. Refuse cleanup if it has acquired user state.
runuser -u ncc-access -- node --input-type=module -e '
import {ServiceStore} from "/opt/ncc/app/dist/src/service/store.js";const s=new ServiceStore("/var/lib/ncc-access");try{if(s.db.prepare("SELECT count(*) AS n FROM tasks").get().n!==0)throw new Error("Image has tasks");}finally{s.close();}'
python3 - <<'PY'
from pathlib import Path
root=Path('/var/lib/ncc-access')
allowed={'service.key','service.lock','index.sqlite','index.sqlite-wal','index.sqlite-shm','jobs','detections','detection-temp'}
for p in root.iterdir():
 if p.name not in allowed or p.is_symlink():raise SystemExit('Unexpected access state')
 if p.is_dir():
  if any(p.iterdir()):raise SystemExit('Image acquired private data')
 else:p.unlink()
if any(Path('/srv/ncc-tasks').iterdir()):raise SystemExit('Image acquired task state')
PY
# Keep provenance and dependency licenses; discard only this fresh build cache.
rm -rf /var/cache/ncc-image-build
apt-get clean
printf 'Image installation and Linux strict preflight passed; platform acceptance remains pending.\n'
