#!/usr/bin/env python3
"""Clear free ext4 root blocks in a new private copy of an offline GPT raw disk."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import struct
import subprocess
import zlib


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raw', required=True, type=Path)
    parser.add_argument('--sha256', required=True)
    parser.add_argument('--output-directory', required=True, type=Path)
    args = parser.parse_args()
    source = args.raw.absolute()
    if source.is_symlink() or not stat.S_ISREG(source.lstat().st_mode):
        raise SystemExit('Input must be an offline ordinary raw file')
    output = args.output_directory.absolute()
    if '..' in output.parts or output.exists() or output.is_symlink():
        raise SystemExit('Output must be a new directory without links or traversal')
    parent = output.parent.resolve(strict=True)
    if parent != output.parent or parent.stat().st_uid != os.getuid() or parent.stat().st_mode & 0o022:
        raise SystemExit('Output parent must be owned and not writable by others')
    if digest(source) != args.sha256:
        raise SystemExit('Offline raw input digest mismatch')
    for tool in ['e2fsck', 'zerofree', 'cp']:
        if shutil.which(tool) is None:
            raise SystemExit('Missing host tool: ' + tool)
    os.umask(0o077)
    output.mkdir(mode=0o700)
    receipt = {'schemaVersion': 1, 'sourceRawSha256': args.sha256,
               'sourceRawBytes': source.stat().st_size, 'phase': 'inspect-gpt',
               'sourceModified': False, 'mountedFilesystemUsed': False}

    def save():
        (output / 'sanitization.json').write_text(json.dumps(receipt, indent=2) + '\n')

    save()
    with source.open('rb') as stream:
        stream.seek(512)
        header = stream.read(512)
        assert header[:8] == b'EFI PART', 'GPT required'
        size = struct.unpack_from('<I', header, 12)[0]
        assert 92 <= size <= 512
        check = bytearray(header[:size])
        check[16:20] = b'\0' * 4
        assert zlib.crc32(check) & 0xffffffff == struct.unpack_from('<I', header, 16)[0]
        lba = struct.unpack_from('<Q', header, 72)[0]
        count, width, crc = struct.unpack_from('<III', header, 80)
        assert 0 < count <= 1024 and 128 <= width <= 1024
        stream.seek(lba * 512)
        entries = stream.read(count * width)
        assert zlib.crc32(entries) & 0xffffffff == crc
        roots, partitions = [], []
        for index in range(count):
            entry = entries[index * width:(index + 1) * width]
            if entry[:16] == b'\0' * 16:
                continue
            first, last = struct.unpack_from('<QQ', entry, 32)
            offset, length = first * 512, (last - first + 1) * 512
            assert 0 < offset and length > 0 and offset + length <= source.stat().st_size
            assert all(offset + length <= p['offset'] or p['offset'] + p['bytes'] <= offset for p in partitions)
            part = {'index': index + 1, 'offset': offset, 'bytes': length}
            partitions.append(part)
            stream.seek(offset + 1024 + 56)
            ext4 = stream.read(2) == b'\x53\xef'
            stream.seek(offset + 1024 + 120)
            if ext4 and stream.read(16).rstrip(b'\0') == b'cloudimg-rootfs':
                roots.append(part)
        assert len(roots) == 1, 'One cloudimg-rootfs ext4 partition required'
        root = roots[0]
        partition = output / 'root.ext4'
        stream.seek(root['offset'])
        with partition.open('xb') as target:
            remaining = root['bytes']
            while remaining:
                block = stream.read(min(8 * 1024**2, remaining))
                assert block
                target.write(block)
                remaining -= len(block)
            target.flush()
            os.fsync(target.fileno())
    receipt['rootPartition'] = root
    for stage, command in [
        ('filesystem-before', ['e2fsck', '-fn', str(partition)]),
        ('zerofree-dry', ['zerofree', '-n', '-v', str(partition)]),
        ('zerofree', ['zerofree', '-v', str(partition)]),
        ('filesystem-after', ['e2fsck', '-fn', str(partition)])
    ]:
        receipt['phase'] = stage
        save()
        with (output / (stage + '.log')).open('xb') as log:
            result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT)
        receipt[stage + 'ExitCode'] = result.returncode
        save()
        assert result.returncode == 0, stage + ' failed; preserve this output'
    candidate = output / 'image.raw'
    subprocess.run(['cp', '--reflink=auto', '--sparse=always', '--', str(source), str(candidate)], check=True)
    with candidate.open('r+b', buffering=0) as target, partition.open('rb') as clean:
        target.seek(root['offset'])
        written = 0
        while block := clean.read(8 * 1024**2):
            view = memoryview(block)
            while view:
                length = target.write(view)
                assert length > 0
                view = view[length:]
            written += len(block)
        assert written == root['bytes']
        os.fsync(target.fileno())
    # Full writes above are essential: sparse skipping would retain the old nonzero bytes.
    with source.open('rb') as before, candidate.open('rb') as after, partition.open('rb') as clean:
        position = 0
        while position < source.stat().st_size:
            inside = root['offset'] <= position < root['offset'] + root['bytes']
            boundary = root['offset'] + root['bytes'] if inside else root['offset'] if position < root['offset'] else source.stat().st_size
            length = min(8 * 1024**2, boundary - position)
            old, new = before.read(length), after.read(length)
            assert len(old) == length and new == (clean.read(length) if inside else old)
            position += length
    assert digest(source) == args.sha256, 'Source changed; candidate rejected'
    receipt.update({'phase': 'cleaned-copy-created', 'sanitizedRawSha256': digest(candidate),
                    'rootPartitionWrittenBytes': written, 'nonRootBytesUnchanged': True,
                    'requiresWholeDiskKeyScanAndIndependentClone': True,
                    'distributionApproved': False})
    save()
    print(json.dumps({'outputDirectory': str(output), 'rawSha256': receipt['sanitizedRawSha256'],
                      'distributionApproved': False}))


if __name__ == '__main__':
    main()
