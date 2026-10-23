#!/usr/bin/env python3
"""Build one source-bound guest archive in a private, clean checkout; never build a VM."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / 'scripts/desktop-guest-source.ts'
LOADER = ROOT / 'node_modules/tsx/dist/loader.mjs'


def command(argv, cwd):
    return subprocess.check_output(argv, cwd=cwd, text=True).strip()


def inputs(checkout, compiled=False):
    return json.loads(command(['node', '--import', str(LOADER), str(HELPER),
                               str(checkout), *(['--compiled'] if compiled else [])], ROOT))


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def verify_bundle(directory):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError('Expected a regular bundle directory')
    manifest_path, archive = directory / 'guest-source.json', directory / 'source.tar.gz'
    if any(p.is_symlink() or not p.is_file() for p in [manifest_path, archive]):
        raise ValueError('Bundle files must be regular files')
    manifest = json.loads(manifest_path.read_text())
    if manifest.get('schemaVersion') != 2 or sha256(archive) != manifest.get('sourceArchiveSha256'):
        raise ValueError('Guest source archive digest or schema differs')
    expected = manifest.get('files', {})
    if not expected or 'dist/src/report/ui-assets.js' not in expected:
        raise ValueError('Guest source archive has no compiled UI binding')
    seen = set()
    with tarfile.open(archive, 'r:gz') as incoming:
        for member in incoming:
            name = member.name
            if (not member.isfile() or name.startswith('/') or
                    '..' in name.split('/') or name in seen or name not in expected):
                raise ValueError('Unexpected guest archive member: ' + name)
            seen.add(name)
            with incoming.extractfile(member) as stream:
                if hashlib.file_digest(stream, 'sha256').hexdigest() != expected[name]:
                    raise ValueError('Guest archive file differs: ' + name)
    if seen != set(expected):
        raise ValueError('Guest source archive input list differs')
    return manifest


def build_bundle(checkout, output):
    if sys.platform != 'linux':
        raise ValueError('The production guest source build requires Linux')
    checkout = checkout.resolve(strict=True)
    before = inputs(checkout)
    source = command(['git', 'rev-parse', 'HEAD'], checkout)
    if not re.fullmatch('[a-f0-9]{40}', source):
        raise ValueError('Invalid source commit')
    if command(['git', 'status', '--porcelain', '--untracked-files=all', '--',
                '.', ':!node_modules', ':!.runtime'], checkout):
        raise ValueError('Guest inputs must be committed in a clean checkout')
    # The caller chooses a new private directory. Existing files, links and prior
    # incomplete attempts are retained for inspection instead of being replaced.
    output = output.absolute()
    parent = output.parent
    parent_identity = parent.lstat()
    if (parent.resolve(strict=True) != parent or not parent.is_dir() or
            parent_identity.st_uid != os.getuid() or parent_identity.st_mode & 0o077):
        raise ValueError('Bundle parent must be a private owned directory without aliases')
    output.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(prefix='tianpeng-guest-source-', dir=output) as temporary:
        build = Path(temporary) / 'checkout'
        subprocess.run(['git', 'clone', '--quiet', '--shared', '--no-checkout',
                        str(checkout), str(build)], check=True)
        subprocess.run(['git', 'checkout', '--quiet', '--detach', source], cwd=build, check=True)
        # No ignored dist or node_modules is copied from the caller. Production
        # outputs therefore come from this one frozen install/build, not old files.
        subprocess.run(['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'], cwd=build, check=True)
        subprocess.run(['pnpm', 'build'], cwd=build, check=True)
        after = inputs(build, compiled=True)
        source_after = {name: value for name, value in after['files'].items()
                        if not name.startswith('dist/')}
        if (source_after != before['files'] or
                after['runtimePackage'] != before['runtimePackage'] or
                after['runtimeLockSha256'] != before['runtimeLockSha256'] or
                inputs(checkout) != before or command(['git', 'rev-parse', 'HEAD'], checkout) != source):
            raise ValueError('Guest inputs or generated UI changed; commit the matching production build first')
        archive = output / 'source.tar.gz'
        with archive.open('xb') as raw, gzip.GzipFile(filename='', fileobj=raw, mode='wb', mtime=0) as zipped:
            with tarfile.open(fileobj=zipped, mode='w|', format=tarfile.PAX_FORMAT) as outgoing:
                for name, expected in after['files'].items():
                    path = build / name
                    identity = path.lstat()
                    if (not stat.S_ISREG(identity.st_mode) or path.resolve(strict=True) != path or
                            sha256(path) != expected):
                        raise ValueError('Guest input changed while packing: ' + name)
                    member = tarfile.TarInfo(name)
                    member.size = identity.st_size
                    member.mode = 0o755 if identity.st_mode & 0o111 else 0o644
                    member.uid = member.gid = member.mtime = 0
                    with path.open('rb') as stream:
                        outgoing.addfile(member, stream)
        manifest = {'schemaVersion': 2, 'sourceCommit': source,
                    'sourceArchiveSha256': sha256(archive), **after}
        with (output / 'guest-source.json').open('x') as stream:
            json.dump(manifest, stream, ensure_ascii=False, indent=2)
            stream.write('\n')
        verify_bundle(output)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--checkout', type=Path, default=ROOT)
    choice = parser.add_mutually_exclusive_group(required=True)
    choice.add_argument('--output-directory', type=Path)
    choice.add_argument('--verify', type=Path)
    args = parser.parse_args()
    manifest = (verify_bundle(args.verify) if args.verify else
                build_bundle(args.checkout, args.output_directory))
    print(json.dumps({'sourceCommit': manifest['sourceCommit'],
                      'sourceArchiveSha256': manifest['sourceArchiveSha256'],
                      'files': len(manifest['files']), 'imageBuilt': False,
                      'platformAcceptancePassed': False}))


if __name__ == '__main__':
    main()
