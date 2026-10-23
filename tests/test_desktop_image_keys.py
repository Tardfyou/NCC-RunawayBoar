"""Exercise real private-key validation, encrypted unknowns and a chunk boundary."""
from pathlib import Path
import base64
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/audit-desktop-image-keys.py'


class ImageKeysTest(unittest.TestCase):
    def test_real_keys_match_only_the_known_factory_fingerprint(self):
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ed25519, ec
        known = ed25519.Ed25519PrivateKey.generate()
        other = ec.generate_private_key(ec.SECP256R1())
        public = known.public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
        fingerprint = 'SHA256:' + base64.b64encode(hashlib.sha256(base64.b64decode(public.split()[1])).digest()).decode().rstrip('=')
        block = known.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH, serialization.NoEncryption())
        otherblock = other.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        encrypted = other.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.BestAvailableEncryption(b'only-this-test-fixture'))
        with tempfile.TemporaryDirectory(prefix='ncc-image-keys-') as temporary:
            root = Path(temporary)
            os.chmod(root, 0o700)
            raw = root / 'fixture.raw'
            with raw.open('xb') as stream:
                stream.write(b'\0' * (8 * 1024**2 - 20))
                stream.write(block + b'\0' + otherblock + b'\0' + encrypted + b'\0' + block)
                stream.write(b'-----BEGIN RSA PRIVATE KEY-----\ninvalid\n-----END RSA PRIVATE KEY-----\n')
            (root / 'known.json').write_text(json.dumps([fingerprint]))
            command = [sys.executable, str(SCRIPT), '--raw', str(raw), '--known-fingerprints', str(root / 'known.json'), '--output-directory', str(root / 'scan')]
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(result.stdout)
            self.assertTrue(report['scanCompleted'])
            self.assertEqual(report['scannedLogicalBytes'], raw.stat().st_size)
            self.assertEqual(report['counts']['validatedUniqueKeys'], 2)
            self.assertEqual(report['counts']['encrypted-unvalidated'], 1)
            self.assertEqual(report['counts']['rejected'], 1)
            self.assertEqual(report['validatedMatchingFactoryHostKeys'], 1)
            self.assertEqual(report['matchingFactoryKeyTypes'], {'Ed25519': 1})
            self.assertFalse(report['distributionApproved'])
            self.assertNotIn(fingerprint, result.stdout)
            self.assertNotIn('BEGIN OPENSSH', result.stdout)
            self.assertEqual((root / 'scan').stat().st_mode & 0o777, 0o700)
            for path in (root / 'scan/private').iterdir():
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)


if __name__ == '__main__':
    unittest.main()
