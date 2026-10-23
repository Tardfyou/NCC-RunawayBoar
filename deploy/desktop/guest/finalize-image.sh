#!/usr/bin/env bash
# Run only after build/smoke validation in the same fresh image builder. Stream/export before reboot.
set -euo pipefail
umask 0077
[ "$(id -u)" -eq 0 ] && [ "$(hostname)" = ncc-desktop-image-builder ] && [ -f /run/ncc-desktop-image-build ] || exit 1
systemctl stop ncc-access.service ncc-local-init.service
/opt/ncc/runtime/bin/node --input-type=module - <<'JS'
import { readdirSync } from 'node:fs';
if (readdirSync('/srv/ncc-tasks').length) throw new Error('Refusing to seal an image with task/evidence state');
JS
# The factory smoke only queries/pairs and checks that an unconfigured model refuses admission.
runuser -u ncc-access -- /opt/ncc/runtime/bin/node --input-type=module - <<'JS'
import {ServiceStore} from '/opt/ncc/app/dist/src/service/store.js';
const s=new ServiceStore('/var/lib/ncc-access');
try {for(const table of ['tasks','materials','detections','model_settings']) if(s.db.prepare("SELECT name FROM sqlite_master WHERE name=?").get(table) && s.db.prepare('SELECT count(*) AS n FROM '+table).get().n!==0) throw new Error('Factory image contains user state');} finally{s.close()}
JS
python3 - <<'PY'
from pathlib import Path
root=Path('/var/lib/ncc-access')
allowed={'service.key','service.lock','index.sqlite','index.sqlite-wal','index.sqlite-shm','jobs','detections','detection-temp'}
for p in root.iterdir():
 if p.name not in allowed or p.is_symlink():raise SystemExit('Unexpected access state')
 if p.is_dir():
  if any(p.iterdir()):raise SystemExit('Factory image contains private data')
 else:p.unlink()
p=Path('/srv/ncc-control/model.key')
if p.exists():p.unlink()
p=Path('/var/lib/ncc-local/installation-id')
if p.exists():p.unlink()
PY
dpkg-query -W -f='${binary:Package}\t${Version}\n' > /etc/ncc/system-packages.tsv
chmod 644 /etc/ncc/system-packages.tsv
# The caller must already have authenticated its export connection before host keys are removed.
find /etc/ssh -maxdepth 1 -type f -name 'ssh_host_*' -delete
rm -f /root/.ssh/authorized_keys /root/.bash_history /home/ncc-desktop/.ssh/authorized_keys
cat > /etc/ssh/sshd_config.d/90-ncc-image.conf <<'SSH'
PermitRootLogin no
PasswordAuthentication no
SSH
chmod 644 /etc/ssh/sshd_config.d/90-ncc-image.conf
cloud-init clean --logs --seed --machine-id
# The configured appliance needs a new identity, without an interactive firstboot prompt.
truncate -s 0 /etc/machine-id
chmod 444 /etc/machine-id
# Keep no builder identity or entropy state in the reusable factory image.
printf 'tianpeng\n' > /etc/hostname
sed -i 's/ncc-desktop-image-builder/tianpeng/g' /etc/hosts
rm -f /var/lib/systemd/random-seed /var/lib/dbus/machine-id
ln -s /etc/machine-id /var/lib/dbus/machine-id
apt-get clean
sync
