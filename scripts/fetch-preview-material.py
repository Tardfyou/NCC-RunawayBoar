#!/usr/bin/env python3
"""Reassemble authenticated CI inputs and verify their committed full-file digest."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument('platform', choices=['windows-x64', 'darwin-arm64', 'darwin-x64'])
parser.add_argument('output', type=Path)
args = parser.parse_args()
metadata = json.loads(Path('deploy/desktop/preview-materials.json').read_text())
item = metadata['items'][args.platform]
repository = metadata['repository']
expected = {item['prefix'] + str(i).zfill(3) for i in range(item['parts'])}
deadline = time.monotonic() + 1800
while True:
    pages = json.loads(subprocess.check_output([
        'gh', 'api', '--paginate', '--slurp',
        f"repos/{repository}/releases/{metadata['materialReleaseId']}/assets?per_page=100"
    ]))
    present = {asset['name'] for page in pages for asset in page if asset['state'] == 'uploaded'}
    count = len(present & expected)
    print(f'{args.platform}: {count}/{len(expected)} input chunks ready', flush=True)
    if expected <= present:
        break
    if time.monotonic() >= deadline:
        raise SystemExit('Timed out waiting for versioned build materials')
    time.sleep(20)

args.output.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='tianpeng-input-') as temporary:
    subprocess.run([
        'gh', 'release', 'download', metadata['materialTag'], '--repo', repository,
        '--pattern', item['prefix'] + '*', '--dir', temporary
    ], check=True)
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
        if args.output.exists():
            raise SystemExit('Refusing to replace an existing build input')
        pending.rename(args.output)
    finally:
        pending.unlink(missing_ok=True)
print(f'Verified {args.platform} input: {size} bytes', flush=True)
