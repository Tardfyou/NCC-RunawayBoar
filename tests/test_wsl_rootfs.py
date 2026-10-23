"""Archive-level checks for the WSL factory derivation, without booting a guest."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/make-wsl-rootfs.py'
MANAGED_FSTAB = b'# Managed WSL guest: no cloud EFI/root device mounts.\n'


def member(name, body=b'', *, mode=0o644, link=None):
    info = tarfile.TarInfo(name)
    info.uid = info.gid = 0
    info.mode = mode
    info.mtime = 0
    info.size = len(body)
    if link is not None:
        info.type = tarfile.SYMTYPE
        info.linkname = link
        info.size = 0
    return info, None if link is not None else io.BytesIO(body)


def describe(path):
    result = {}
    with tarfile.open(path, 'r:*') as archive:
        for item in archive:
            assert item.name not in result
            result[item.name] = (
                item.type, item.uid, item.gid, item.mode, item.mtime,
                item.linkname, item.size,
                archive.extractfile(item).read() if item.isfile() else None
            )
    return result


class WslRootfsTests(unittest.TestCase):
    def run_recipe(self, source, output):
        return subprocess.run(
            [sys.executable, '-B', str(SCRIPT), '--source', str(source), '--output', str(output)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=False
        )

    def test_existing_compressed_wsl_rootfs_changes_only_machine_id(self):
        with tempfile.TemporaryDirectory() as directory:
            source, output = Path(directory) / 'source.tar.gz', Path(directory) / 'derived.tar.gz'
            with tarfile.open(source, 'w:gz', format=tarfile.PAX_FORMAT) as archive:
                for info, data in [
                    member('etc/machine-id', b'uninitialized\n', mode=0o444),
                    member('var/lib/dbus/machine-id', link='/etc/machine-id'),
                    member('etc/fstab', MANAGED_FSTAB),
                    member('etc/cloud/cloud-init.disabled'),
                    member('opt/ncc/app/dist/native/renameat2', b'compiled-fixture', mode=0o755),
                    member('usr/lib/systemd/system/systemd-firstboot.service', b'ConditionFirstBoot=yes\n'),
                    member('etc/systemd/system/multi-user.target.wants/ncc-access.service', link='/etc/systemd/system/ncc-access.service')
                ]:
                    archive.addfile(info, data)
            source_digest = hashlib.sha256(source.read_bytes()).hexdigest()
            completed = self.run_recipe(source, output)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), source_digest)
            before, after = describe(source), describe(output)
            self.assertEqual(set(before), set(after))
            changed = {name for name in before if before[name] != after[name]}
            self.assertEqual(changed, {'etc/machine-id'})
            self.assertEqual(after['etc/machine-id'], (tarfile.REGTYPE, 0, 0, 0o444, 0, '', 0, b''))
            receipt = json.loads(completed.stdout)
            self.assertEqual(receipt['sha256'], hashlib.sha256(output.read_bytes()).hexdigest())
            self.assertFalse(receipt['platformVerified'])

    def test_cloud_mount_and_resolver_normalization_remains_in_effect(self):
        with tempfile.TemporaryDirectory() as directory:
            source, output = Path(directory) / 'source.tar', Path(directory) / 'derived.tar.gz'
            with tarfile.open(source, 'w') as archive:
                for info, data in [
                    member('etc/fstab', b'LABEL=UEFI /boot/efi vfat defaults 0 1\n'),
                    member('etc/resolv.conf', b'nameserver 192.0.2.1\n'),
                    member('etc/netplan/50-cloud-init.yaml', b'network: {}\n'),
                    member('etc/machine-id', link='/run/factory-machine-id'),
                    member('var/lib/dbus/machine-id', link='/etc/machine-id')
                ]:
                    archive.addfile(info, data)
            completed = self.run_recipe(source, output)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            members = describe(output)
            self.assertNotIn('etc/resolv.conf', members)
            self.assertNotIn('etc/netplan/50-cloud-init.yaml', members)
            self.assertEqual(members['etc/fstab'][-1], MANAGED_FSTAB)
            self.assertEqual(members['etc/machine-id'], (tarfile.REGTYPE, 0, 0, 0o444, 0, '', 0, b''))
            self.assertEqual(members['var/lib/dbus/machine-id'][5], '/etc/machine-id')

    def test_duplicate_and_escaping_members_are_still_rejected(self):
        for names in [
            ['etc/machine-id', './etc/machine-id'],
            ['etc/fstab', 'etc/fstab'],
            ['/etc/machine-id'],
            ['etc/../machine-id']
        ]:
            with self.subTest(names=names), tempfile.TemporaryDirectory() as directory:
                source, output = Path(directory) / 'source.tar', Path(directory) / 'derived.tar.gz'
                with tarfile.open(source, 'w') as archive:
                    for name in names:
                        info, data = member(name, b'fixture')
                        archive.addfile(info, data)
                completed = self.run_recipe(source, output)
                self.assertNotEqual(completed.returncode, 0)
                self.assertEqual(completed.stdout, '')

    def test_existing_output_is_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            source, output = Path(directory) / 'source.tar', Path(directory) / 'derived.tar.gz'
            with tarfile.open(source, 'w'):
                pass
            output.write_bytes(b'existing artifact')
            completed = self.run_recipe(source, output)
            self.assertNotEqual(completed.returncode, 0)
            self.assertEqual(output.read_bytes(), b'existing artifact')

    def test_gnu_sparse_pax_payload_is_written_as_a_valid_regular_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, output = root / 'source.tar', root / 'derived.tar.gz'
            payload = root / 'payload'
            with payload.open('wb') as sparse:
                sparse.write(b'head')
                sparse.seek(2 * 1024 ** 2 - 4)
                sparse.write(b'tail')
            payload.chmod(0o640)
            created = subprocess.run(
                ['tar', '--format=pax', '--sparse', '--sparse-version=1.0',
                 '-cf', str(source), '-C', str(root), 'payload'],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False
            )
            self.assertEqual(created.returncode, 0, created.stderr.decode())
            with tarfile.open(source) as archive:
                original = archive.getmember('payload')
                self.assertIsNotNone(original.sparse)
                self.assertEqual(original.pax_headers['GNU.sparse.major'], '1')
                self.assertEqual(original.pax_headers['GNU.sparse.minor'], '0')
                expected = hashlib.sha256(archive.extractfile(original).read()).hexdigest()
                metadata = (original.mode, original.uid, original.gid,
                            original.uname, original.gname, original.mtime,
                            original.size, original.linkname)
                other_pax = {k: v for k, v in original.pax_headers.items()
                             if not k.startswith('GNU.sparse.')}
            completed = self.run_recipe(source, output)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            with tarfile.open(output) as archive:
                derived = archive.getmember('payload')
                self.assertIsNone(derived.sparse)
                self.assertFalse(any(k.startswith('GNU.sparse.')
                                     for k in derived.pax_headers))
                self.assertEqual(derived.pax_headers, other_pax)
                self.assertEqual(
                    (derived.mode, derived.uid, derived.gid, derived.uname,
                     derived.gname, derived.mtime, derived.size, derived.linkname),
                    metadata
                )
                self.assertEqual(hashlib.sha256(archive.extractfile(derived).read()).hexdigest(), expected)
            native = subprocess.run(
                ['tar', '-xOzf', str(output), 'payload'],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False
            )
            self.assertEqual(native.returncode, 0, native.stderr.decode())
            self.assertEqual(hashlib.sha256(native.stdout).hexdigest(), expected)


if __name__ == '__main__':
    unittest.main()
