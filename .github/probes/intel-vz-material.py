"""Copy authenticated published local materials from one owned read-only DMG mount."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import subprocess
import tempfile
import uuid

SOURCE = '8be2297dc74fdd4518711882d04b0e60f46293ff'
CONTROLLER_SOURCE = 'b3e3b51234ded2c5492e3575f44e2844a93e2a36'
GH = os.environ['NCC_PROBE_GH']
if not Path(GH).is_absolute():
    raise SystemExit('The bootstrap GitHub client must have an absolute path')
REPOSITORY = 'Tardfyou/NCC-RunawayBoar'
ASSET = 666929524
SIZE = 1677141554
DIGEST = '3aa5a4303bb62b06cf8279642d1834a9d2007ec5999edf331f1a1693dce1782b'
MANIFEST = 'd705d6623c642e53c025d6272441ba20d8058e81f433e4dd32782b71838b20c4'
root = Path(tempfile.mkdtemp(prefix='tianpeng-intel-vz-', dir=Path(os.environ['RUNNER_TEMP']).resolve())).resolve()
root.chmod(0o700)
with Path(os.environ['GITHUB_ENV']).open('a') as output:
    output.write('NCC_INTEL_VZ_ROOT=' + str(root) + '\n')
owner = {'schemaVersion': 1, 'operationId': str(uuid.uuid4()), 'sourceCommit': CONTROLLER_SOURCE, 'materialSourceCommit': SOURCE}
(root / 'host-owner.json').write_text(json.dumps(owner))
(root / 'host-owner.json').chmod(0o600)
record = {'schemaVersion': 1, 'recordedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
          'sourceCommit': SOURCE, 'controllerSourceCommit': CONTROLLER_SOURCE, 'probeCommit': os.environ['GITHUB_SHA'], 'assetId': ASSET,
          'assetBytes': SIZE, 'assetSha256': DIGEST, 'vmStartAttempted': False,
          'realModelRequests': 0, 'humanApprovalRuns': 0, 'dmgCleanup': 'not-attached'}
mount = root / 'dmg-mount'
mount.mkdir(mode=0o700)
image = root / 'published-intel.dmg'
device = None
mount_identity = None

def command(argv, timeout=120):
    result = subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError(argv[0] + ' failed: ' + result.stderr.decode(errors='replace')[-4096:])
    return result.stdout

def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def owned_mount():
    current = mount.stat()
    if (current.st_dev, current.st_ino) != mount_identity:
        raise RuntimeError('Owned DMG mount identity changed; retained')
    info = plistlib.loads(command(['/usr/bin/hdiutil', 'info', '-plist']))
    matches = []
    for item in info.get('images', []):
        if Path(item.get('image-path', '')).resolve() != image:
            continue
        for entity in item.get('system-entities', []):
            if entity.get('mount-point') == str(mount) and entity.get('dev-entry') == device:
                matches.append(entity)
    if len(matches) != 1:
        raise RuntimeError('Owned DMG device no longer matches attach receipt; retained')

failure = None
try:
    asset = json.loads(command([GH, 'api', f'repos/{REPOSITORY}/releases/assets/{ASSET}']))
    if (asset['id'], asset['size'], asset['digest'], asset['state']) != (ASSET, SIZE, 'sha256:' + DIGEST, 'uploaded'):
        raise RuntimeError('Published asset identity changed')
    with image.open('xb') as output:
        subprocess.run([GH, 'api', f'repos/{REPOSITORY}/releases/assets/{ASSET}', '-H', 'Accept: application/octet-stream'], stdout=output, check=True, timeout=1200)
    if image.stat().st_size != SIZE or sha(image) != DIGEST:
        raise RuntimeError('Downloaded published DMG bytes do not match fixed receipt')
    record['downloadVerified'] = True
    command(['/usr/bin/hdiutil', 'verify', str(image)], 180)
    record['dmgCleanup'] = 'unknown-retained-until-ephemeral-runner-exits'
    attached = plistlib.loads(command(['/usr/bin/hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', str(mount), '-plist', str(image)], 180))
    entities = [item for item in attached['system-entities'] if item.get('mount-point') == str(mount)]
    if len(entities) != 1 or not re.fullmatch(r'/dev/disk[0-9]+(?:s[0-9]+)*', entities[0].get('dev-entry', '')):
        raise RuntimeError('Attach did not return one owned mount device; retained')
    device = entities[0]['dev-entry']
    mounted = mount.stat()
    mount_identity = (mounted.st_dev, mounted.st_ino)
    owned_mount()
    record['mountedReadOnly'] = True
    source = mount / 'Tianpeng.app' / 'Contents' / 'Resources' / 'local'
    manifest_path = source / 'manifest.json'
    if sha(manifest_path) != MANIFEST:
        raise RuntimeError('Published signed material manifest differs from package receipt')
    manifest = json.loads(manifest_path.read_bytes())
    item = manifest['platforms']['darwin-x64']
    if item['buildId'] != 'f11f7cef-35e5-45e3-a23c-0f2c89649205':
        raise RuntimeError('Unexpected guest build ID')
    target = root / 'materials'
    target.mkdir(mode=0o700)
    seen = set()
    for entry in [item['image'], *item['tools']]:
        name = entry['path']
        if name in seen or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._/-]*', name) or any(part in ('', '.', '..') for part in name.split('/')):
            raise RuntimeError('Invalid or repeated material path')
        seen.add(name)
        path = source
        for part in name.split('/'):
            path = path / part
            if path.is_symlink():
                raise RuntimeError('Published material contains a link')
        status = path.lstat()
        if not stat.S_ISREG(status.st_mode) or status.st_nlink != 1 or sha(path) != entry['sha256']:
            raise RuntimeError('Published material digest or identity mismatch')
        if entry is item['image'] and status.st_size != entry['size']:
            raise RuntimeError('Published image size mismatch')
        destination = target / name
        destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with path.open('rb') as input_stream, destination.open('xb') as output:
            shutil.copyfileobj(input_stream, output, 4 * 1024 * 1024)
        destination.chmod(0o755 if status.st_mode & 0o111 else 0o644)
        if sha(destination) != entry['sha256']:
            raise RuntimeError('Copied material digest mismatch')
    shutil.copyfile(manifest_path, target / 'manifest.json')
    (target / 'manifest.json').chmod(0o644)
    record.update(materialsVerified=True, bundledManifestSha256=MANIFEST,
                  imageSha256=item['image']['sha256'], tools=item['tools'], buildId=item['buildId'])
except BaseException as error:
    failure = error
    record['error'] = {'type': type(error).__name__, 'message': str(error)[:8192]}
finally:
    if device is not None:
        try:
            owned_mount()
            command(['/usr/bin/hdiutil', 'detach', device], 60)
            record['dmgCleanup'] = 'owned-device-detached'
        except BaseException as error:
            record['dmgCleanup'] = 'unknown-retained-until-ephemeral-runner-exits'
            record['dmgCleanupError'] = {'type': type(error).__name__, 'message': str(error)[:4096]}
            failure = failure or error
    (root / 'intel-vz-material.json').write_text(json.dumps(record, indent=2) + '\n')
    print('NCC_INTEL_VZ_MATERIAL ' + json.dumps(record), flush=True)
if failure:
    raise SystemExit(1)
