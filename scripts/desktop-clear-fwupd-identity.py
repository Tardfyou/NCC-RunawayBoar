#!/usr/bin/env python3
"""Remove a fresh factory's paired fwupd identity in a new offline raw copy."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import struct
import subprocess
import sys
import zlib


TARGETS = {'/var/lib/fwupd/pki/secret.key': 0o600,
           '/var/lib/fwupd/pki/client.pem': 0o644}


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raw', type=Path, required=True)
    parser.add_argument('--sha256', required=True)
    parser.add_argument('--known-fingerprints', type=Path, required=True)
    parser.add_argument('--source-manifest', type=Path, required=True)
    parser.add_argument('--output-directory', type=Path, required=True)
    args = parser.parse_args()
    source, output = args.raw.absolute(), args.output_directory.absolute()
    assert not source.is_symlink() and stat.S_ISREG(source.lstat().st_mode)
    assert re.fullmatch('[0-9a-f]{64}', args.sha256) and digest(source) == args.sha256
    assert '..' not in output.parts and not output.exists() and not output.is_symlink()
    parent = output.parent.resolve(strict=True)
    assert parent == output.parent and parent.stat().st_uid == os.getuid() and not parent.stat().st_mode & 0o022
    known = json.loads(args.known_fingerprints.read_text())
    assert isinstance(known, list) and len(known) == len(set(known)) == 3
    assert all(isinstance(fp, str) and re.fullmatch(r'SHA256:[A-Za-z0-9+/]+', fp) for fp in known)
    manifest_bytes = args.source_manifest.read_bytes()
    manifest = json.loads(manifest_bytes)
    assert isinstance(manifest['files'], dict) and manifest['files']
    assert re.fullmatch('[0-9a-f]{64}', manifest['sourceArchiveSha256'])
    for name, expected in manifest['files'].items():
        assert re.fullmatch(r'[A-Za-z0-9_./-]+', name) and not name.startswith('/') and '..' not in Path(name).parts
        assert re.fullmatch('[0-9a-f]{64}', expected)
    for tool in ['debugfs', 'e2fsck', 'zerofree', 'cp']:
        assert shutil.which(tool), 'Missing host tool: ' + tool
    from cryptography import x509
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    os.umask(0o077)
    output.mkdir(mode=0o700)
    private = output / 'private'
    private.mkdir(mode=0o700)
    receipt = {'schemaVersion': 1, 'phase': 'inspect-gpt', 'sourceRawSha256': args.sha256,
               'sourceRawBytes': source.stat().st_size, 'sourceModified': False,
               'distributionApproved': False, 'mountedFilesystemUsed': False}

    def save():
        (output / 'identity-derivation.json').write_text(json.dumps(receipt, indent=2) + '\n')

    save()
    # Read only the bounded GPT root selector; the reused zero tool rechecks the resulting GPT.
    with source.open('rb') as stream:
        stream.seek(512)
        header = stream.read(512)
        assert header[:8] == b'EFI PART'
        size = struct.unpack_from('<I', header, 12)[0]
        assert 92 <= size <= 512
        check = bytearray(header[:size]); check[16:20] = b'\0' * 4
        assert zlib.crc32(check) & 0xffffffff == struct.unpack_from('<I', header, 16)[0]
        lba = struct.unpack_from('<Q', header, 72)[0]
        count, width, crc = struct.unpack_from('<III', header, 80)
        assert 0 < count <= 1024 and 128 <= width <= 1024
        stream.seek(lba * 512)
        entries = stream.read(count * width)
        assert zlib.crc32(entries) & 0xffffffff == crc
        partitions, roots = [], []
        for index in range(count):
            entry = entries[index * width:(index + 1) * width]
            if entry[:16] == b'\0' * 16:
                continue
            first, last = struct.unpack_from('<QQ', entry, 32)
            offset, length = first * 512, (last - first + 1) * 512
            assert 0 < offset and length > 0 and offset + length <= source.stat().st_size
            assert all(offset + length <= p_start or p_start + p_length <= offset for p_start, p_length in partitions)
            partitions.append((offset, length))
            stream.seek(offset + 1080); ext4 = stream.read(2) == b'\x53\xef'
            stream.seek(offset + 1144)
            if ext4 and stream.read(16).rstrip(b'\0') == b'cloudimg-rootfs':
                roots.append((offset, length))
        assert len(roots) == 1, 'One cloudimg-rootfs ext4 root required'
        offset, length = roots[0]
        partition = private / 'identity.ext4'
        stream.seek(offset)
        with partition.open('xb') as target:
            remaining = length
            while remaining:
                block = stream.read(min(8 * 1024**2, remaining)); assert block
                target.write(block); remaining -= len(block)
    with (private / 'filesystem-before.log').open('xb') as log:
        assert subprocess.run(['e2fsck', '-fn', str(partition)], stdout=log, stderr=subprocess.STDOUT).returncode == 0

    def quote(value):
        assert not any(ord(char) < 32 or ord(char) == 127 for char in str(value))
        return '"' + str(value).replace('\\', '\\\\').replace('"', '\\"') + '"'

    def debug(command, label, writable=False):
        result = subprocess.run(['debugfs'] + (['-w'] if writable else []) + ['-R', command, str(partition)], capture_output=True, text=True)
        (private / (label + '.log')).write_text(result.stdout + result.stderr)
        assert result.returncode == 0
        return result.stdout + result.stderr

    originals = {}
    for index, (name, mode) in enumerate(TARGETS.items()):
        text = debug('stat ' + name, 'stat-' + str(index))
        assert 'Type: regular' in text and int(re.search(r'Mode:\s+([0-7]+)', text)[1], 8) == mode
        assert int(re.search(r'User:\s+(\d+)', text)[1]) == int(re.search(r'Group:\s+(\d+)', text)[1]) == 0
        assert int(re.search(r'Links:\s+(\d+)', text)[1]) == 1
        target = private / ('identity-' + str(index))
        debug('dump ' + name + ' ' + quote(target), 'dump-' + str(index)); target.chmod(0o600)
        originals[name] = target.read_bytes()
    key = serialization.load_pem_private_key(originals['/var/lib/fwupd/pki/secret.key'], password=None)
    cert = x509.load_pem_x509_certificate(originals['/var/lib/fwupd/pki/client.pem'])
    assert isinstance(key, rsa.RSAPrivateKey) and isinstance(cert.public_key(), rsa.RSAPublicKey)
    assert key.public_key().public_numbers() == cert.public_key().public_numbers(), 'fwupd key/certificate mismatch; retained'
    encoded = key.public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
    fingerprint = 'SHA256:' + base64.b64encode(hashlib.sha256(base64.b64decode(encoded.split()[1])).digest()).decode().rstrip('=')
    assert fingerprint not in known
    (private / 'factory-fingerprints.json').write_text(json.dumps(known + [fingerprint], indent=2) + '\n')
    receipt.update(phase='paired-identity-verified', keyAndCertificateMatched=True, knownFactoryFingerprintCount=4)
    save()
    for index, name in enumerate(TARGETS):
        debug('rm ' + name, 'unlink-' + str(index), writable=True)
        text = debug('stat ' + name, 'absent-' + str(index))
        assert 'File not found by ext2_lookup' in text and 'Inode:' not in text
    # Read the source directly from the derived filesystem, rather than trusting its earlier tar.
    for index, (name, expected) in enumerate(manifest['files'].items()):
        target = private / ('source-' + str(index))
        debug('dump /opt/ncc/app/' + name + ' ' + quote(target), 'source-' + str(index))
        target.chmod(0o600); assert digest(target) == expected, 'Derived installed source mismatch'
    intermediate = private / 'identity.raw'
    subprocess.run(['cp', '--reflink=auto', '--sparse=always', '--', str(source), str(intermediate)], check=True)
    with intermediate.open('r+b', buffering=0) as target, partition.open('rb') as clean:
        target.seek(offset); written = 0
        while block := clean.read(8 * 1024**2):
            view = memoryview(block)
            while view:
                count = target.write(view); assert count > 0; view = view[count:]; written += count
        assert written == length; os.fsync(target.fileno())
    helper = Path(__file__).with_name('desktop-zero-free-blocks.py')
    with (private / 'zero-tool.log').open('xb') as log:
        result = subprocess.run([sys.executable, str(helper), '--raw', str(intermediate), '--sha256', digest(intermediate), '--output-directory', str(output / 'clean')], stdout=log, stderr=subprocess.STDOUT)
    assert result.returncode == 0, 'Zero tool failed; preserve output without retry'
    sanitized = json.loads((output / 'clean/sanitization.json').read_text())
    assert sanitized['phase'] == 'cleaned-copy-created' and sanitized['nonRootBytesUnchanged']
    final = output / 'clean/image.raw'
    # Compare non-root bytes against the actual original, not only the intermediate copy.
    with source.open('rb') as before, final.open('rb') as after:
        for start, size in [(0, offset), (offset + length, source.stat().st_size - offset - length)]:
            before.seek(start); after.seek(start)
            while size:
                count = min(size, 8 * 1024**2); assert before.read(count) == after.read(count); size -= count
    assert digest(source) == args.sha256
    receipt.update(phase='identity-derived-copy-created', removedPaths=sorted(TARGETS),
                   bothPathsAbsent=True, sourceModified=False, nonRootBytesUnchanged=True,
                   installedSourceFilesMatched=len(manifest['files']), sourceManifestSha256=hashlib.sha256(manifest_bytes).hexdigest(),
                   sourceArchiveSha256=manifest['sourceArchiveSha256'], outputRawSha256=digest(final),
                   outputRawBytes=final.stat().st_size, zeroToolSha256=digest(helper),
                   requiresWholeRawScanQcowCompareAndIndependentClone=True,
                   preDerivationLogicalTarIsNotFinalFilesystemProof=True)
    save()
    print(json.dumps({'outputRaw': str(final), 'rawSha256': receipt['outputRawSha256'],
                      'sourceFilesMatched': len(manifest['files']), 'knownFactoryFingerprintCount': 4,
                      'distributionApproved': False}))


if __name__ == '__main__':
    main()
