"""Exercise real offline fwupd identity removal and certificate mismatch refusal."""
from pathlib import Path
import base64
import datetime
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import uuid
import zlib

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ['mkfs.ext4', 'debugfs', 'zerofree', 'e2fsck', 'cp']


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


@unittest.skipUnless(all(shutil.which(tool) for tool in TOOLS), 'Linux ext4 host tools required')
class FwupdIdentityTest(unittest.TestCase):
    def setUp(self):
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ed25519, rsa
        self.temporary = tempfile.TemporaryDirectory(prefix='ncc-fwupd-identity-')
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.root.chmod(0o700)
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        fingerprints = []
        for _ in range(3):
            public = ed25519.Ed25519PrivateKey.generate().public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
            fingerprints.append('SHA256:' + base64.b64encode(hashlib.sha256(base64.b64decode(public.split()[1])).digest()).decode().rstrip('='))
        (self.root / 'ssh.json').write_text(json.dumps(fingerprints))
        (self.root / 'ssh.json').chmod(0o600)
        self.files = {'src/check.js': b'export const fixture="source";\n',
                      'dist/check.js': b'export const fixture="compiled";\n'}
        (self.root / 'source.json').write_text(json.dumps({'files': {name: hashlib.sha256(value).hexdigest() for name, value in self.files.items()}, 'sourceArchiveSha256': 'a' * 64}))

    def raw(self, certificate_key):
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.x509.oid import NameOID
        seed = self.root / 'seed'
        seed.mkdir()
        subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'fwupd-synthetic-fixture')])
        now = datetime.datetime.now(datetime.timezone.utc)
        certificate = x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(certificate_key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1)).sign(certificate_key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM)
        payloads = {'opt/ncc/app/' + name: value for name, value in self.files.items()}
        payloads['var/lib/fwupd/pki/secret.key'] = self.key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        payloads['var/lib/fwupd/pki/client.pem'] = certificate
        for name, value in payloads.items():
            target = seed / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(value)
            target.chmod(0o644 if name.endswith('client.pem') else 0o600)
        partition = self.root / 'fixture.ext4'
        with partition.open('xb') as stream:
            stream.truncate(32 * 1024**2)
        subprocess.run(['mkfs.ext4', '-q', '-F', '-L', 'cloudimg-rootfs', '-d', str(seed), str(partition)], check=True, capture_output=True)
        for name, mode in [('/var/lib/fwupd/pki/secret.key', '0100600'), ('/var/lib/fwupd/pki/client.pem', '0100644')]:
            for field, value in [('uid', '0'), ('gid', '0'), ('mode', mode)]:
                subprocess.run(['debugfs', '-w', '-R', 'sif ' + name + ' ' + field + ' ' + value, str(partition)], check=True, capture_output=True)
        size, offset = 36 * 1024**2, 1024**2
        entries = bytearray(128 * 128)
        entries[:16] = uuid.UUID('0fc63daf-8483-4772-8e79-3d69d8477de4').bytes_le
        entries[16:32] = uuid.uuid4().bytes_le
        struct.pack_into('<QQ', entries, 32, offset // 512, (offset + partition.stat().st_size) // 512 - 1)
        header = bytearray(512)
        header[:8] = b'EFI PART'
        struct.pack_into('<II', header, 8, 0x10000, 92)
        struct.pack_into('<QQQQ', header, 24, 1, size // 512 - 1, 34, size // 512 - 34)
        header[56:72] = uuid.uuid4().bytes_le
        struct.pack_into('<QIII', header, 72, 2, 128, 128, zlib.crc32(entries) & 0xffffffff)
        struct.pack_into('<I', header, 16, zlib.crc32(header[:92]) & 0xffffffff)
        raw = self.root / 'source.raw'
        with raw.open('xb') as stream:
            stream.truncate(size)
            stream.seek(512); stream.write(header); stream.write(entries)
            stream.seek(48 * 1024); stream.write(b'NCC non-root fixture marker')
            stream.seek(offset)
            with partition.open('rb') as source:
                shutil.copyfileobj(source, stream)
        return raw

    def run_cleaner(self, raw, output):
        return subprocess.run([sys.executable, '-B', str(ROOT / 'scripts/desktop-clear-fwupd-identity.py'), '--raw', str(raw), '--sha256', digest(raw), '--known-fingerprints', str(self.root / 'ssh.json'), '--source-manifest', str(self.root / 'source.json'), '--output-directory', str(output)], capture_output=True, text=True)

    def scan(self, raw, fingerprints, output):
        result = subprocess.run([sys.executable, '-B', str(ROOT / 'scripts/audit-desktop-image-keys.py'), '--raw', str(raw), '--known-fingerprints', str(fingerprints), '--output-directory', str(output)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertTrue(report['scanCompleted'])
        self.assertEqual(report['knownFactoryFingerprintCount'], 4)
        return report

    def test_paired_identity_clears_and_original_and_live_source_stay_unchanged(self):
        raw = self.raw(self.key)
        original = digest(raw)
        output = self.root / 'derived with spaces'
        result = self.run_cleaner(raw, output)
        self.assertEqual(result.returncode, 0, result.stderr)
        receipt = json.loads((output / 'identity-derivation.json').read_text())
        self.assertEqual(receipt['phase'], 'identity-derived-copy-created')
        self.assertEqual(receipt['installedSourceFilesMatched'], 2)
        self.assertTrue(receipt['nonRootBytesUnchanged'])
        self.assertFalse(receipt['distributionApproved'])
        self.assertEqual(digest(raw), original)
        for name in ['/var/lib/fwupd/pki/secret.key', '/var/lib/fwupd/pki/client.pem']:
            stat = subprocess.run(['debugfs', '-R', 'stat ' + name, str(output / 'clean/root.ext4')], capture_output=True, text=True)
            self.assertIn('File not found by ext2_lookup', stat.stdout + stat.stderr)
        for index, (name, expected) in enumerate(self.files.items()):
            target = self.root / ('live-source-' + str(index))
            subprocess.run(['debugfs', '-R', 'dump /opt/ncc/app/' + name + ' ' + str(target), str(output / 'clean/root.ext4')], check=True, capture_output=True)
            self.assertEqual(target.read_bytes(), expected)
        fingerprints = output / 'private/factory-fingerprints.json'
        self.assertEqual(self.scan(raw, fingerprints, self.root / 'before-scan')['validatedMatchingFactoryHostKeys'], 1)
        self.assertEqual(self.scan(output / 'clean/image.raw', fingerprints, self.root / 'after-scan')['validatedMatchingFactoryHostKeys'], 0)
        self.assertNotIn('BEGIN PRIVATE KEY', result.stdout)
        for fingerprint in json.loads(fingerprints.read_text()):
            self.assertNotIn(fingerprint, result.stdout)
        self.assertEqual(fingerprints.stat().st_mode & 0o777, 0o600)

    def test_mismatched_certificate_refuses_before_unlink_and_original_stays_unchanged(self):
        from cryptography.hazmat.primitives.asymmetric import rsa
        raw = self.raw(rsa.generate_private_key(public_exponent=65537, key_size=2048))
        original = digest(raw)
        output = self.root / 'rejected'
        result = self.run_cleaner(raw, output)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('fwupd key/certificate mismatch', result.stderr)
        self.assertFalse((output / 'clean').exists())
        self.assertFalse((output / 'private/identity.raw').exists())
        for name in ['/var/lib/fwupd/pki/secret.key', '/var/lib/fwupd/pki/client.pem']:
            stat = subprocess.run(['debugfs', '-R', 'stat ' + name, str(output / 'private/identity.ext4')], capture_output=True, text=True)
            self.assertIn('Type: regular', stat.stdout)
        self.assertEqual(digest(raw), original)


if __name__ == '__main__':
    unittest.main()
