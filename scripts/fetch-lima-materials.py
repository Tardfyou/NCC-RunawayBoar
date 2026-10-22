#!/usr/bin/env python3
"""Fetch a pinned native VZ helper and its Linux guest agent; never execute downloaded code."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile
import urllib.request

VERSION = '2.2.1'
ARCHIVES = {
    'x64': ('x86_64', '6b776e4bc41f358e6ee01fefcc78e2eb26f11635a0fcff632234af77a566c6c4'),
    'arm64': ('arm64', '9e9eacce88f37e185c346bad73aa6136f738d8cdf8c3bb23cd42b071824bc66e'),
}


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--architecture', required=True, choices=ARCHIVES)
    parser.add_argument('--output', required=True)
    parser.add_argument('--archive', help='Use an already downloaded archive, still verifying its pinned digest')
    args = parser.parse_args()
    root = Path(args.output).resolve()
    root.mkdir(parents=True, exist_ok=True)
    if any(root.iterdir()):
        raise SystemExit('Output must be empty; existing materials are preserved')
    archive_arch, expected = ARCHIVES[args.architecture]
    name = f'lima-{VERSION}-Darwin-{archive_arch}.tar.gz'
    url = f'https://github.com/lima-vm/lima/releases/download/v{VERSION}/{name}'
    archive = Path(args.archive) if args.archive else root / name
    if not args.archive:
        urllib.request.urlretrieve(url, archive)
    if sha(archive) != expected:
        raise SystemExit('Lima release archive digest mismatch')
    linux_arch = 'aarch64' if args.architecture == 'arm64' else 'x86_64'
    selected = {
        'bin/limactl',
        f'share/lima/lima-guestagent.Linux-{linux_arch}.gz',
        'share/lima/templates/default.yaml',
        'share/doc/lima/LICENSE',
        'share/doc/lima/VERSION',
    }
    tools = []
    with tarfile.open(archive, 'r:gz') as incoming:
        for member in incoming:
            name = member.name.removeprefix('./')
            if name not in selected:
                continue
            if not member.isfile() or member.size > 64 * 1024 ** 2:
                raise SystemExit('Invalid Lima archive member')
            selected.remove(name)
            path = root / 'lima' / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with incoming.extractfile(member) as stream, path.open('xb') as output:
                while chunk := stream.read(1024 * 1024):
                    output.write(chunk)
            path.chmod(0o755 if name == 'bin/limactl' else 0o644)
            tools.append({'path': 'lima/' + name, 'sha256': sha(path)})
    if selected:
        raise SystemExit('Missing required Lima components')
    metadata = {
        'schemaVersion': 1, 'version': VERSION, 'platform': 'darwin-' + args.architecture,
        'source': url, 'archiveSha256': expected, 'license': 'Apache-2.0',
        'sourceRevision': '27bc4c4b101e27994e01e36566a0f2091bbca507',
        'minimumMacOS': '26.0.0',
        'tools': sorted(tools, key=lambda t: t['path']), 'platformVerified': False,
    }
    (root / 'lima-materials.json').write_text(json.dumps(metadata, indent=2) + '\n')
    print(json.dumps({'directory': str(root), 'platform': metadata['platform'], 'verifiedFiles': len(tools), 'platformVerified': False}))


if __name__ == '__main__':
    main()
