#!/usr/bin/env python3
"""Reassemble authenticated CI inputs and verify their committed full-file digest."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument('platform', choices=['win32-x64', 'darwin-arm64', 'darwin-x64'])
parser.add_argument('output', type=Path)
args = parser.parse_args()
metadata = json.loads(Path('deploy/desktop/preview-materials.json').read_text())
item = metadata['items'][args.platform]
repository = metadata['repository']
if (metadata['schemaVersion'] != 2 or item['kind'] != 'local-kit-tar'
        or not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository)
        or not re.fullmatch(r'[A-Za-z0-9_.-]+', item['prefix'])
        or not re.fullmatch(r'[a-f0-9]{64}', item['sha256'])
        or not 1 <= item['parts'] <= 256 or not item['bytes'] > 0):
    raise SystemExit('Invalid pinned local-kit metadata')
release_id = metadata['materialReleaseId']
release = json.loads(subprocess.check_output([
    'gh', 'api', f'repos/{repository}/releases/{release_id}'
]))
if release['id'] != release_id or release['tag_name'] != metadata['materialTag']:
    raise SystemExit('Build-material release identity changed')
expected = {item['prefix'] + str(i).zfill(3) for i in range(item['parts'])}
deadline = time.monotonic() + 1800
while True:
    pages = []
    for page in range(1, 101):
        assets = json.loads(subprocess.check_output([
            'gh', 'api', f'repos/{repository}/releases/{release_id}/assets?per_page=100&page={page}'
        ]))
        pages.append(assets)
        if len(assets) < 100:
            break
    else:
        raise SystemExit('Too many build-material assets')
    present = {asset['name']: asset for page in pages for asset in page if asset['state'] == 'uploaded'}
    count = len(present.keys() & expected)
    print(f'{args.platform}: {count}/{len(expected)} input chunks ready', flush=True)
    if expected <= present.keys():
        break
    if time.monotonic() >= deadline:
        raise SystemExit('Timed out waiting for versioned build materials')
    time.sleep(20)

args.output.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='tianpeng-input-') as temporary:
    def download(name):
        # Read each already enumerated asset ID; never resolve the mutable tag again.
        asset = present[name]
        destination = Path(temporary) / name
        with destination.open('xb') as output:
            subprocess.run([
                'gh', 'api', f"repos/{repository}/releases/assets/{asset['id']}",
                '-H', 'Accept: application/octet-stream'
            ], stdout=output, check=True)
        if destination.stat().st_size != asset['size']:
            raise RuntimeError('Downloaded build-input chunk size mismatch')
        with destination.open('rb') as source:
            digest = 'sha256:' + hashlib.file_digest(source, 'sha256').hexdigest()
        if asset.get('digest') != digest:
            raise RuntimeError('Downloaded build-input chunk digest mismatch')
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download, sorted(expected)))
    hasher = hashlib.sha256()
    size = 0
    pending = args.output.with_suffix(args.output.suffix + '.pending')
    try:
        with pending.open('xb') as target:
            for name in sorted(expected):
                with (Path(temporary) / name).open('rb') as source:
                    while block := source.read(4 * 1024**2):
                        target.write(block)
                        hasher.update(block)
                        size += len(block)
            target.flush()
            os.fsync(target.fileno())
        if size != item['bytes'] or hasher.hexdigest() != item['sha256']:
            raise SystemExit('Assembled input size or digest mismatch')
        # A same-directory hard link provides no-replace publication on NTFS and POSIX.
        os.link(pending, args.output)
    finally:
        pending.unlink(missing_ok=True)
print(f'Verified {args.platform} local kit: {size} bytes', flush=True)
