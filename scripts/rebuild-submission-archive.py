#!/usr/bin/env python3
"""Rebuild a deterministic submission archive from an extracted package."""
import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import stat
import tarfile
import tempfile


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_relative_path(value: str) -> PurePosixPath:
    if not value or '\\' in value or '\x00' in value:
        raise ValueError('unsafe archive path')
    path = PurePosixPath(value)
    if path.is_absolute() or any(part in {'', '.', '..'} for part in path.parts) or path.as_posix() != value:
        raise ValueError('unsafe archive path')
    return path


def member_path(root: Path, relative: PurePosixPath) -> Path:
    current = root
    for part in relative.parts:
        current = current / part
        try:
            if current.is_symlink():
                raise ValueError(f'symlink package path component: {relative}')
        except OSError as error:
            raise ValueError(f'cannot inspect package path: {relative}') from error
    return current


def reject_symlink_components(path: Path) -> Path:
    absolute = Path(os.path.abspath(path))
    current = Path(absolute.anchor)
    for part in absolute.parts[1:]:
        current = current / part
        try:
            if current.is_symlink():
                raise ValueError(f'symlink output path component: {current}')
        except OSError as error:
            raise ValueError(f'cannot inspect output path: {current}') from error
    return absolute


def atomic_write(path: Path, content: bytes) -> None:
    absolute = reject_symlink_components(path)
    if absolute.exists() and not stat.S_ISREG(absolute.lstat().st_mode):
        raise ValueError(f'output path must be a regular file: {absolute}')
    descriptor, temporary_name = tempfile.mkstemp(prefix=f'.{absolute.name}.', dir=absolute.parent)
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.chmod(0o600)
        os.replace(temporary, absolute)
    except Exception:
        try:
            temporary.unlink()
        except FileNotFoundError:
            pass
        raise


def archive_bytes(payload: dict[str, tuple[bytes, int]]) -> bytes:
    raw = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w|') as bundle:
            for name, (content, mode) in sorted(payload.items()):
                safe_relative_path(name)
                entry = tarfile.TarInfo(name)
                entry.size = len(content)
                entry.mode = mode
                entry.mtime = 0
                entry.uid = entry.gid = 0
                entry.uname = entry.gname = ''
                bundle.addfile(entry, io.BytesIO(content))
    return raw.getvalue()


def rebuild(extracted_root: Path, output_archive: Path) -> dict[str, object]:
    root = extracted_root.resolve(strict=True)
    manifest_path = member_path(root, PurePosixPath('PACKAGE-MANIFEST.json'))
    if not manifest_path.is_file():
        raise ValueError('package manifest is missing or not a regular file')
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    if manifest.get('schemaVersion') != 1 or manifest.get('manifestSelfHashExcluded') is not True:
        raise ValueError('unsupported package manifest')
    payload: dict[str, tuple[bytes, int]] = {}
    seen: set[str] = set()
    for item in manifest['files']:
        name = item['path']
        relative = safe_relative_path(name)
        if name in seen or name == 'PACKAGE-MANIFEST.json':
            raise ValueError(f'duplicate or reserved package path: {name}')
        seen.add(name)
        path = member_path(root, relative)
        if not path.is_file():
            raise ValueError(f'missing or unsafe package file: {name}')
        content = path.read_bytes()
        mode = path.stat().st_mode & 0o777
        if len(content) != item['bytes'] or sha256(content) != item['sha256'] or oct(mode) != item['mode']:
            raise ValueError(f'package member mismatch: {name}')
        payload[name] = (content, mode)
    payload['PACKAGE-MANIFEST.json'] = (manifest_bytes, 0o644)
    rebuilt = archive_bytes(payload)
    output_archive = reject_symlink_components(output_archive)
    output_archive.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    atomic_write(output_archive, rebuilt)
    return {'archiveSha256': sha256(rebuilt), 'archiveBytes': len(rebuilt), 'payloadFiles': len(payload)}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('extracted_root', type=Path)
    parser.add_argument('output_archive', type=Path)
    args = parser.parse_args()
    print(json.dumps(rebuild(args.extracted_root, args.output_archive), sort_keys=True))


if __name__ == '__main__':
    main()
