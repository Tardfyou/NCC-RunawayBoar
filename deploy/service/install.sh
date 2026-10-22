#!/usr/bin/env bash
# Administrator-only installation into an already deployed strict Linux target.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo 'Run this installer as the deployment administrator.' >&2; exit 1; }
[ -f /opt/ncc/app/dist/src/service/main.js ] && [ -x /opt/ncc/runtime/bin/node ] || { echo 'Deploy and build /opt/ncc/app with Node 24+ first.' >&2; exit 1; }
systemd-sysusers /opt/ncc/app/deploy/strict/ncc-agent.sysusers
getent passwd ncc-access >/dev/null || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin ncc-access
install -d -m 755 -o root -g root /etc/ncc /srv/ncc-tasks
install -d -m 700 -o ncc-access -g ncc-access /var/lib/ncc-access
[ -f /etc/ncc/service.json ] || install -m 644 -o root -g root /opt/ncc/app/deploy/service/service.example.json /etc/ncc/service.json
chown -R root:root /opt/ncc/app /opt/ncc/runtime
chmod 755 /opt/ncc/app/deploy/service/task-control
visudo -cf /opt/ncc/app/deploy/service/ncc-access.sudoers
install -m 440 -o root -g root /opt/ncc/app/deploy/service/ncc-access.sudoers /etc/sudoers.d/ncc-access
install -m 644 -o root -g root /opt/ncc/app/deploy/service/ncc-access.service /etc/systemd/system/ncc-access.service
systemctl daemon-reload
systemctl enable --now ncc-access.service
echo 'Access service installed. Configure workspace ownership/model profiles in /etc/ncc/service.json; generate a five-minute pairing code under ncc-access.'
