"""Verify one immutable refreshed kit, then sign its private VZ helper for this probe."""
import datetime
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import tarfile
import tempfile
import uuid

CONTROLLER = '9197cec92e5a3f06c133e5f5e34700679a1e99c9'
SOURCE = '7413bda4820ac3904710f59beb07237b3520669d'
SOURCE_ARCHIVE = '9d0c46e738f0f9eaa2119bf10b7b0b1e78a996acf7229752ee1d6efc7662ef40'
REPOSITORY = 'Tardfyou/NCC-RunawayBoar'
PIN = json.loads(Path('.github/probes/refreshed-kit-pin.json').read_text())
GH = os.environ['NCC_PROBE_GH']
assert Path(GH).is_absolute()
assert PIN['releaseId'] == 421556796 and PIN['tag'] == 'v0.1.0-desktop-materials.8'
assert PIN['materialCommit'] == '77009990124f9358203cc2a2ece04a3370370b5f'
assert type(PIN['assetId']) is int and PIN['assetId'] > 0

def run(argv, timeout=180):
    environment = os.environ.copy() if argv[0] == GH else {
        key: os.environ[key] for key in ['HOME', 'TMPDIR', 'LANG'] if key in os.environ
    }
    if argv[0] != GH:
        environment['PATH'] = '/usr/bin:/bin:/usr/sbin:/sbin'
    result = subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False, env=environment)
    if result.returncode:
        raise RuntimeError(argv[0] + ' failed: ' + result.stderr.decode(errors='replace')[-4096:])
    return result.stdout

def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

root = Path(tempfile.mkdtemp(prefix='tianpeng-refreshed-intel-', dir=Path(os.environ['RUNNER_TEMP']).resolve())).resolve()
root.chmod(0o700)
with Path(os.environ['GITHUB_ENV']).open('a') as output:
    output.write('NCC_INTEL_VZ_ROOT=' + str(root) + '\n')
marker = {'schemaVersion': 1, 'operationId': str(uuid.uuid4()), 'sourceCommit': CONTROLLER, 'materialSourceCommit': SOURCE}
(root / 'host-owner.json').write_text(json.dumps(marker))
(root / 'host-owner.json').chmod(0o600)
record = {'schemaVersion': 1, 'recordedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
          'sourceCommit': SOURCE, 'controllerSourceCommit': CONTROLLER, 'probeCommit': os.environ['GITHUB_SHA'],
          'materialPin': PIN, 'vmStartAttempted': False, 'realModelRequests': 0, 'humanApprovalRuns': 0}
failure = None
try:
    release = json.loads(run([GH, 'api', f'repos/{REPOSITORY}/releases/{PIN["releaseId"]}']))
    assert release['id'] == PIN['releaseId'] and release['tag_name'] == PIN['tag'] and release['draft'] is True
    assert release['target_commitish'] == PIN['materialCommit']
    asset = json.loads(run([GH, 'api', f'repos/{REPOSITORY}/releases/assets/{PIN["assetId"]}']))
    assert (asset['id'], asset['name'], asset['size'], asset['digest'], asset['state']) == (PIN['assetId'], PIN['name'], PIN['bytes'], 'sha256:' + PIN['sha256'], 'uploaded')
    archive = root / 'verified-input.tar'
    with archive.open('xb') as output:
        subprocess.run([GH, 'api', f'repos/{REPOSITORY}/releases/assets/{PIN["assetId"]}', '-H', 'Accept: application/octet-stream'], stdout=output, check=True, timeout=1800)
    assert archive.stat().st_size == PIN['bytes'] and sha(archive) == PIN['sha256']
    target = root / 'materials'
    target.mkdir(mode=0o700)
    seen = set()
    extracted = 0
    with tarfile.open(archive, 'r:') as packed:
        for member in packed:
            name = member.name.removeprefix('./').rstrip('/')
            if name == '' and member.isdir():
                continue
            path = PurePosixPath(name)
            assert name and not path.is_absolute() and all(p not in ('', '.', '..') for p in name.split('/'))
            assert name not in seen and len(seen) < 1024
            seen.add(name)
            destination = target.joinpath(*path.parts)
            if member.isdir():
                destination.mkdir(parents=True, exist_ok=True, mode=0o700)
            else:
                assert member.isreg() and not member.issym() and not member.islnk()
                extracted += member.size
                assert extracted <= PIN['bytes']
                destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                with packed.extractfile(member) as source, destination.open('xb') as output:
                    while block := source.read(4 * 1024**2):
                        output.write(block)
                destination.chmod(0o755 if member.mode & 0o111 else 0o644)
    manifest_path = target / 'manifest.json'
    assert sha(manifest_path) == PIN['manifestSha256']
    manifest = json.loads(manifest_path.read_bytes())
    item = manifest['platforms']['darwin-x64']
    assert item['buildId'] == PIN['buildId'] and item['image']['sha256'] == PIN['imageSha256']
    provenance = json.loads((target / 'image-provenance.json').read_bytes())
    assert provenance['build']['sourceArchiveSha256'] == SOURCE_ARCHIVE
    assert provenance['build']['sourceCommit'] == SOURCE
    for entry in [item['image'], *item['tools']]:
        path = target.joinpath(*PurePosixPath(entry['path']).parts)
        assert path.is_relative_to(target) and not path.is_symlink()
        status = path.lstat()
        assert stat.S_ISREG(status.st_mode) and status.st_nlink == 1
        assert sha(path) == entry['sha256']
        if entry is item['image']:
            assert status.st_size == entry['size']
    tool = next(entry for entry in item['tools'] if entry['path'] == 'lima/bin/limactl')
    original = tool['sha256']
    lima = target / tool['path']
    run(['/usr/bin/codesign', '--force', '--sign', '-', '--options', 'runtime', '--timestamp=none', '--entitlements', 'deploy/desktop/entitlements.lima.plist', str(lima)])
    run(['/usr/bin/codesign', '--verify', '--strict', str(lima)])
    tool['sha256'] = sha(lima)
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    record.update(inputKitVerified=True, materialsVerified=True, inputManifestSha256=PIN['manifestSha256'],
                  stagedManifestSha256=sha(manifest_path), imageSha256=item['image']['sha256'],
                  originalLimaSha256=original, probeSignedLimaSha256=tool['sha256'],
                  signingScope='private-probe-copy-ad-hoc-virtualization-entitlement', buildId=item['buildId'])
except BaseException as error:
    failure = error
    record['error'] = {'type': type(error).__name__, 'message': str(error)[:8192]}
finally:
    (root / 'intel-vz-material.json').write_text(json.dumps(record, indent=2) + '\n')
    print('NCC_INTEL_VZ_MATERIAL ' + json.dumps(record), flush=True)
if failure:
    raise SystemExit(1)
