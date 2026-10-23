"""Actual ext4 regression: deleted bytes clear, allocated bytes and source stay intact."""
from pathlib import Path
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

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/desktop-zero-free-blocks.py'


class FreeBlocksTest(unittest.TestCase):
    @unittest.skipUnless(all(shutil.which(t) for t in ['mkfs.ext4', 'debugfs', 'zerofree', 'e2fsck']), 'Linux ext4 host tools required')
    def test_deleted_bytes_clear_but_live_files_and_original_do_not_change(self):
        with tempfile.TemporaryDirectory(prefix='ncc-free-blocks-') as temporary:
            root = Path(temporary)
            os.chmod(root, 0o700)
            partition = root / 'fixture.ext4'
            with partition.open('xb') as stream:
                stream.truncate(48 * 1024**2)
            subprocess.run(['mkfs.ext4', '-q', '-F', '-L', 'cloudimg-rootfs', str(partition)], check=True, capture_output=True)
            marker = b'NCC-SYNTHETIC-DELETED-FILE-MARKER\n' * 2048
            live = b'NCC allocated product content stays identical\n' * 64
            (root / 'deleted-input').write_bytes(marker)
            (root / 'live-input').write_bytes(live)
            commands = root / 'debugfs-commands'
            commands.write_text(f'write {root / "deleted-input"} /deleted\nwrite {root / "live-input"} /live\nrm /deleted\n')
            subprocess.run(['debugfs', '-w', '-f', str(commands), str(partition)], check=True, capture_output=True)
            size, offset = 64 * 1024**2, 1024**2
            raw = root / 'source.raw'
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
            with raw.open('xb') as stream:
                stream.truncate(size)
                stream.seek(512)
                stream.write(header)
                stream.write(entries)
                stream.seek(offset)
                stream.write(partition.read_bytes())
            before = raw.read_bytes()
            self.assertIn(marker, before)
            digest = hashlib.sha256(before).hexdigest()
            command = [sys.executable, str(SCRIPT), '--raw', str(raw), '--sha256', digest, '--output-directory']
            result = subprocess.run(command + [str(root / 'clean')], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            after = (root / 'clean/image.raw').read_bytes()
            self.assertNotIn(marker, after)
            self.assertEqual(raw.read_bytes(), before)
            self.assertEqual(after[:offset], before[:offset])
            self.assertEqual(after[offset + partition.stat().st_size:], before[offset + partition.stat().st_size:])
            subprocess.run(['debugfs', '-R', f'dump /live {root / "live-output"}', str(root / 'clean/root.ext4')], check=True, capture_output=True)
            self.assertEqual((root / 'live-output').read_bytes(), live)
            receipt = json.loads((root / 'clean/sanitization.json').read_text())
            self.assertTrue(receipt['nonRootBytesUnchanged'])
            self.assertFalse(receipt['distributionApproved'])
            # Reusing outputs, symlink output targets and symlink inputs all fail closed.
            self.assertNotEqual(subprocess.run(command + [str(root / 'clean')], capture_output=True).returncode, 0)
            (root / 'linked-output').symlink_to(root / 'clean', target_is_directory=True)
            self.assertNotEqual(subprocess.run(command + [str(root / 'linked-output')], capture_output=True).returncode, 0)
            (root / 'linked-input').symlink_to(raw)
            self.assertNotEqual(subprocess.run([sys.executable, str(SCRIPT), '--raw', str(root / 'linked-input'), '--sha256', digest, '--output-directory', str(root / 'unused')], capture_output=True).returncode, 0)
            self.assertFalse((root / 'unused').exists())


if __name__ == '__main__':
    unittest.main()
