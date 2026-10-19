#!/usr/bin/env python3
"""Rebuild the deterministic review archive from an extracted package."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import stat
import tarfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def archive_bytes(payload):
    raw = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w|') as bundle:
            for name, (content, mode) in sorted(payload.items()):
                info = tarfile.TarInfo(name)
                info.size = len(content)
                info.mode = mode
                info.mtime = 0
                info.uid = info.gid = 0
                info.uname = info.gname = ''
                bundle.addfile(info, io.BytesIO(content))
    return raw.getvalue()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('extracted_root', type=Path)
    parser.add_argument('output_archive', type=Path)
    args = parser.parse_args()
    root = args.extracted_root.resolve(strict=True)
    manifest_path = root / 'PACKAGE-MANIFEST.json'
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    payload = {}
    for item in manifest['files']:
        relative = PurePosixPath(item['path'])
        assert not relative.is_absolute() and all(part not in ('', '.', '..') for part in relative.parts)
        path = root.joinpath(*relative.parts)
        assert path.is_file() and not path.is_symlink(), item['path']
        content = path.read_bytes()
        mode = path.stat().st_mode & 0o777
        assert len(content) == item['bytes'] and sha(content) == item['sha256'], item['path']
        assert oct(mode) == item['mode'], item['path']
        payload[item['path']] = (content, mode)
    payload['PACKAGE-MANIFEST.json'] = (manifest_bytes, 0o644)
    rebuilt = archive_bytes(payload)
    args.output_archive.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    args.output_archive.write_bytes(rebuilt)
    args.output_archive.chmod(0o600)
    print(json.dumps({'archiveSha256': sha(rebuilt), 'archiveBytes': len(rebuilt), 'payloadFiles': len(payload)}, sort_keys=True))


if __name__ == '__main__':
    main()
