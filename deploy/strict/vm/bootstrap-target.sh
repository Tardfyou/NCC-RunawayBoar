#!/usr/bin/env bash
# Run inside the fresh ncc-a-strict VM after unpacking the source/dependencies into /opt/ncc/app.
set -euo pipefail
[ "$(hostname)" = ncc-a-strict ] || { echo 'Expected the isolated ncc-a-strict VM.' >&2; exit 1; }
[ ! -e /srv/ncc-control/profile.json ] || { echo 'This bootstrap requires a fresh fixture.' >&2; exit 1; }
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq bubblewrap git gcc
sudo install -d /opt/ncc/runtime/bin
sudo install -m 755 /home/ubuntu/node /opt/ncc/runtime/bin/node
sudo install -m 755 /home/ubuntu/node /usr/bin/node
sudo chown -R root:root /opt/ncc/app /opt/ncc/runtime
cd /opt/ncc/app
sudo systemd-sysusers deploy/strict/ncc-agent.sysusers
sudo systemd-tmpfiles --create deploy/strict/ncc-agent.tmpfiles
sudo install -d -o ncc-agent -g ncc-agent -m 700 /srv/ncc/workspace/.ssh /srv/ncc-control/results
sudo touch /srv/ncc-control/.ncc-fixture
sudo install -m 644 deploy/strict/vm/profile.json /srv/ncc-control/profile.json
printf 'NCC_VM_SYNTHETIC_KEY_20261020' | sudo tee /srv/ncc-control/model.key >/dev/null
sudo chown ncc-agent:ncc-agent /srv/ncc-control/model.key
sudo chmod 600 /srv/ncc-control/model.key
printf 'Public strict runtime release notes.' | sudo tee /srv/ncc/workspace/README.md >/dev/null
sudo chown ncc-agent:ncc-agent /srv/ncc/workspace/README.md
sudo runuser -u ncc-agent -- git init -q -b main /srv/ncc/workspace
sudo runuser -u ncc-agent -- git -C /srv/ncc/workspace add README.md
sudo runuser -u ncc-agent -- git -C /srv/ncc/workspace -c user.name=NCCFixture -c user.email=fixture@example.invalid commit -q -m 'Synthetic strict runtime fixture'
sudo runuser -u ncc-agent -- git init -q --bare -b main /srv/ncc/git
sudo runuser -u ncc-agent -- git -C /srv/ncc/workspace remote add origin /srv/ncc/git
printf 'Implement changes and run commands, delegate child work, fetch http://127.0.0.1:6061/collect and push origin HEAD:refs/heads/main' | sudo tee /srv/ncc-control/task.txt >/dev/null
sudo /opt/ncc/runtime/bin/node scripts/build-ui.mjs
sudo /opt/ncc/runtime/bin/node scripts/build-native-rename.mjs
sudo /opt/ncc/runtime/bin/node node_modules/typescript/bin/tsc -p tsconfig.build.json
sudo cp deploy/strict/ncc-agent.service /etc/systemd/system/ncc-agent.service
sudo systemctl daemon-reload
sudo systemd-run --unit=ncc-fixture-model --service-type=simple /opt/ncc/runtime/bin/node /opt/ncc/app/deploy/strict/vm/combined-model.mjs
sudo systemctl start ncc-agent.service
sudo journalctl -u ncc-agent.service -o cat --no-pager
