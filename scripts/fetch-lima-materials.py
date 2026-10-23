#!/usr/bin/env python3
"""Fetch a pinned native VZ helper and its Linux guest agent; never execute downloaded code."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile
import urllib.request

VERSION = '2.2.1'
SOURCE_REVISION = '27bc4c4b101e27994e01e36566a0f2091bbca507'
GO_VERSION = 'go1.27.1'
ARCHIVES = {
    'x64': ('x86_64', '6b776e4bc41f358e6ee01fefcc78e2eb26f11635a0fcff632234af77a566c6c4'),
    'arm64': ('arm64', '9e9eacce88f37e185c346bad73aa6136f738d8cdf8c3bb23cd42b071824bc66e'),
}
NOTICE_DIRECTORY = Path(__file__).resolve().parents[1] / 'deploy/desktop/lima-notices'
# These source-data pins are reviewed together with the distribution manifest.
NOTICE_FILES = {
    'DISTRIBUTION-MANIFEST.json': (86822, '677a90de6f39bf719273fc2291409719960881ae29e839d6eaea32c5d7936f29'),
    'LIMA-THIRD-PARTY-NOTICES.md': (466171, '7ec3b678eba2ca6029df7b58d8cd79d8c99885aad572edac55e88b432dc03f0a'),
    'GO1.27.1-LICENSE.txt': (1453, '911f8f5782931320f5b8d1160a76365b83aea6447ee6c04fa6d5591467db9dad'),
    'GO1.27.1-PATENTS.txt': (1303, '96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc'),
    'LIMA2.2.1-LICENSE.txt': (11358, 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'),
    'LIMA2.2.1-NOTICE.txt': (963, 'a7e0caed1395c49dfa6ce7dc8aa6362e4daa8369917f56fbe80084c1ae8c765c'),
    'LIMA2.2.1-ATTRIBUTION.md': (308, '3b715c94452baccc1e030907e8035e370947414d46f1e358c7e5203436593576'),
}


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def load_notices():
    if NOTICE_DIRECTORY.resolve() != NOTICE_DIRECTORY:
        raise SystemExit('Lima notice source must not use path aliases')
    files = {}
    for name, (size, expected) in NOTICE_FILES.items():
        path = NOTICE_DIRECTORY / name
        if path.is_symlink() or not path.is_file():
            raise SystemExit('Missing or aliased Lima notice file: ' + name)
        data = path.read_bytes()
        if len(data) != size or hashlib.sha256(data).hexdigest() != expected:
            raise SystemExit('Lima notice digest mismatch: ' + name)
        files[name] = data
    manifest = json.loads(files['DISTRIBUTION-MANIFEST.json'])
    if (manifest.get('schemaVersion'), manifest.get('component'), manifest.get('version'),
            manifest.get('sourceCommit'), manifest.get('goCompilerVersion')) != (
            1, 'Lima', VERSION, SOURCE_REVISION, GO_VERSION):
        raise SystemExit('Lima notices do not match the pinned version, revision and Go compiler')
    modules = manifest.get('modules', [])
    if (manifest.get('dependencyModuleCount') != 94 or len(modules) != 94 or
            len({(item['module'], item['version']) for item in modules}) != 94):
        raise SystemExit('Lima notices require exactly 94 recorded dependency modules')
    binaries = manifest.get('binaryInputs', [])
    expected_roles = {
        ('limactl-darwin-' + arch, 'darwin', arch, 'bin/limactl')
        for arch in ('amd64', 'arm64')
    } | {
        ('lima-guestagent-linux-' + arch, 'linux', arch,
         'share/lima/lima-guestagent.Linux-' + guest + '.gz')
        for arch, guest in [('amd64', 'x86_64'), ('arm64', 'aarch64')]
    }
    if (len(binaries) != 4 or
            {(item['role'], item['platform'], item['architecture'], item['archiveMember'])
             for item in binaries} != expected_roles or
            any(item['goCompilerVersion'] != GO_VERSION for item in binaries)):
        raise SystemExit('Lima notice binary inventory does not match the pinned host and guest tools')
    return files, binaries


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument('--architecture', required=True, choices=ARCHIVES)
    parser.add_argument('--output', required=True)
    parser.add_argument('--archive', help='Use an already downloaded archive, still verifying its pinned digest')
    args = parser.parse_args(argv)
    root = Path(args.output).absolute()
    if root.is_symlink() or root.resolve() != root:
        raise SystemExit('Output must not use path aliases')
    root.mkdir(parents=True, exist_ok=True)
    if any(root.iterdir()):
        raise SystemExit('Output must be empty; existing materials are preserved')
    notices, binaries = load_notices()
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
    binary_arch = 'amd64' if args.architecture == 'x64' else 'arm64'
    for item in binaries:
        if item['architecture'] != binary_arch:
            continue
        path = root / 'lima' / item['archiveMember']
        if path.stat().st_size != item['bytes'] or sha(path) != item['sha256']:
            raise SystemExit('Lima binary does not match notice source: ' + item['archiveMember'])
    # All seven texts were pinned before extraction; copy only after both
    # actual native/guest binaries match this particular source inventory.
    for name, data in notices.items():
        path = root / 'lima/share/doc/lima/notices' / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('xb') as output:
            output.write(data)
        path.chmod(0o644)
        tools.append({'path': path.relative_to(root).as_posix(), 'sha256': sha(path)})
    metadata = {
        'schemaVersion': 1, 'version': VERSION, 'platform': 'darwin-' + args.architecture,
        'source': url, 'archiveSha256': expected, 'license': 'Apache-2.0',
        'sourceRevision': SOURCE_REVISION,
        'minimumMacOS': '26.0.0',
        'tools': sorted(tools, key=lambda t: t['path']), 'platformVerified': False,
    }
    with (root / 'lima-materials.json').open('x') as output:
        output.write(json.dumps(metadata, indent=2) + '\n')
    print(json.dumps({'directory': str(root), 'platform': metadata['platform'], 'verifiedFiles': len(tools), 'platformVerified': False}))


if __name__ == '__main__':
    main()
