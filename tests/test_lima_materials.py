"""Bind full notice bytes to real pinned Lima archives without running helpers."""
from contextlib import ExitStack, redirect_stdout
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts/fetch-lima-materials.py'
NOTICE_SOURCE = ROOT / 'deploy/desktop/lima-notices'
try:
    COMMON = Path(subprocess.check_output(
        ['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'],
        cwd=ROOT, stderr=subprocess.DEVNULL, text=True
    ).strip()).parent
except (OSError, subprocess.CalledProcessError):
    COMMON = ROOT
CACHE = Path(os.environ.get('NCC_LIMA_ARCHIVE_DIRECTORY',
                            COMMON / '.runtime/desktop-tools/lima-downloads'))
ARCHIVES = {
    'x64': CACHE / 'lima-2.2.1-Darwin-x86_64.tar.gz',
    'arm64': CACHE / 'lima-2.2.1-Darwin-arm64.tar.gz',
}
CACHED = all(path.is_file() for path in ARCHIVES.values())


def load_script():
    spec = importlib.util.spec_from_file_location('fetch_lima_materials', SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class LimaMaterialsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='ncc-lima-notices-')
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.module = load_script()

    def fixture_notices(self):
        directory = self.root / 'notice source'
        shutil.copytree(NOTICE_SOURCE, directory)
        self.module.NOTICE_DIRECTORY = directory
        return directory

    def change_manifest(self, directory, change):
        """Update only the fixture pin to exercise semantic/binary guards too."""
        path = directory / 'DISTRIBUTION-MANIFEST.json'
        data = json.loads(path.read_bytes())
        change(data)
        raw = (json.dumps(data) + '\n').encode()
        path.write_bytes(raw)
        self.module.NOTICE_FILES = dict(self.module.NOTICE_FILES)
        self.module.NOTICE_FILES[path.name] = (len(raw), hashlib.sha256(raw).hexdigest())

    def run_fetch(self, output, architecture='x64'):
        with redirect_stdout(io.StringIO()):
            self.module.main(['--architecture', architecture, '--output', str(output),
                              '--archive', str(ARCHIVES[architecture])])

    @unittest.skipUnless(CACHED, 'Both pinned cached Lima archives required; tests never download')
    def test_both_official_archives_copy_full_bound_notices_without_executing_tools(self):
        with ExitStack() as stack:
            for name in ['subprocess.Popen', 'os.system', 'os.execv', 'os.execve',
                         'urllib.request.urlretrieve']:
                stack.enter_context(mock.patch(name, side_effect=AssertionError(
                    'Fetching cached materials must not execute helpers or download')))
            for architecture in ARCHIVES:
                with self.subTest(architecture=architecture):
                    output = self.root / architecture
                    self.run_fetch(output, architecture)
                    metadata = json.loads((output / 'lima-materials.json').read_bytes())
                    self.assertEqual(metadata['version'], '2.2.1')
                    self.assertEqual(metadata['sourceRevision'], '27bc4c4b101e27994e01e36566a0f2091bbca507')
                    self.assertEqual(metadata['minimumMacOS'], '26.0.0')
                    self.assertEqual(metadata['archiveSha256'], self.module.ARCHIVES[architecture][1])
                    self.assertFalse(metadata['platformVerified'])
                    files = {item['path']: item['sha256'] for item in metadata['tools']}
                    self.assertEqual(len(files), 12)
                    self.assertTrue((output / 'lima/share/doc/lima/LICENSE').is_file())
                    self.assertEqual((output / 'lima/share/doc/lima/VERSION').read_text().strip(), 'v2.2.1')
                    for name in self.module.NOTICE_FILES:
                        target = 'lima/share/doc/lima/notices/' + name
                        self.assertIn(target, files)
                        self.assertEqual((output / target).read_bytes(), (NOTICE_SOURCE / name).read_bytes())
                    for path, expected in files.items():
                        self.assertEqual(self.module.sha(output / path), expected)
                    manifest = json.loads((output / 'lima/share/doc/lima/notices/DISTRIBUTION-MANIFEST.json').read_bytes())
                    self.assertEqual(manifest['dependencyModuleCount'], 94)
                    self.assertEqual(len(manifest['modules']), 94)
                    self.assertEqual(sum(len(item['noticeFiles']) for item in manifest['modules']), 126)

    def test_tampered_and_missing_notice_files_refuse_before_material_copy(self):
        for operation in ['tamper', 'missing']:
            with self.subTest(operation=operation):
                directory = self.root / operation
                shutil.copytree(NOTICE_SOURCE, directory)
                self.module.NOTICE_DIRECTORY = directory
                path = directory / 'LIMA-THIRD-PARTY-NOTICES.md'
                if operation == 'tamper':
                    path.write_bytes(path.read_bytes() + b'altered attribution\n')
                    message = 'Lima notice digest mismatch'
                else:
                    path.unlink()
                    message = 'Missing or aliased Lima notice'
                output = self.root / (operation + '-output')
                with self.assertRaisesRegex(SystemExit, message):
                    self.run_fetch(output)
                self.assertEqual(list(output.iterdir()), [])

    def test_wrong_notice_version_revision_compiler_and_module_count_are_rejected(self):
        directory = self.fixture_notices()
        original = (NOTICE_SOURCE / 'DISTRIBUTION-MANIFEST.json').read_bytes()
        for field, value in [('version', '2.2.0'), ('sourceCommit', '0' * 40),
                             ('goCompilerVersion', 'go1.26.10'), ('dependencyModuleCount', 93)]:
            with self.subTest(field=field):
                (directory / 'DISTRIBUTION-MANIFEST.json').write_bytes(original)
                self.change_manifest(directory, lambda data: data.__setitem__(field, value))
                with self.assertRaisesRegex(SystemExit, 'pinned version|exactly 94'):
                    self.module.load_notices()

    @unittest.skipUnless(CACHED, 'Both pinned cached Lima archives required; tests never download')
    def test_real_host_and_guest_binary_mismatch_preserves_partial_and_copies_no_notices(self):
        directory = self.fixture_notices()
        original = (NOTICE_SOURCE / 'DISTRIBUTION-MANIFEST.json').read_bytes()
        cases = [('limactl-darwin-amd64', 'sha256', '0' * 64),
                 ('lima-guestagent-linux-amd64', 'bytes', 1)]
        for index, (role, field, value) in enumerate(cases):
            with self.subTest(role=role):
                (directory / 'DISTRIBUTION-MANIFEST.json').write_bytes(original)
                def change(data):
                    next(item for item in data['binaryInputs'] if item['role'] == role)[field] = value
                self.change_manifest(directory, change)
                output = self.root / ('partial-' + str(index))
                with self.assertRaisesRegex(SystemExit, 'binary does not match notice source'):
                    self.run_fetch(output)
                self.assertTrue((output / 'lima/bin/limactl').is_file())
                self.assertFalse((output / 'lima-materials.json').exists())
                self.assertFalse((output / 'lima/share/doc/lima/notices').exists())
                before = (output / 'lima/bin/limactl').read_bytes()
                with self.assertRaisesRegex(SystemExit, 'Output must be empty'):
                    self.run_fetch(output)
                self.assertEqual((output / 'lima/bin/limactl').read_bytes(), before)

    def test_existing_output_is_preserved(self):
        output = self.root / 'existing'
        output.mkdir()
        sentinel = output / 'retain.txt'
        sentinel.write_bytes(b'owned earlier material')
        with self.assertRaisesRegex(SystemExit, 'Output must be empty'):
            self.run_fetch(output)
        self.assertEqual(sentinel.read_bytes(), b'owned earlier material')
        self.assertEqual(list(output.iterdir()), [sentinel])

    def test_output_alias_is_refused_without_touching_target(self):
        target = self.root / 'target'
        target.mkdir()
        alias = self.root / 'alias'
        try:
            alias.symlink_to(target, target_is_directory=True)
        except OSError as error:
            self.skipTest('Directory symlink fixture unavailable: ' + str(error))
        with self.assertRaisesRegex(SystemExit, 'Output must not use path aliases'):
            self.run_fetch(alias)
        self.assertEqual(list(target.iterdir()), [])

    @unittest.skipUnless(CACHED, 'Both pinned cached Lima archives required; tests never download')
    def test_cli_reads_canonical_notice_source_when_working_directory_differs(self):
        output = self.root / 'cli output'
        completed = subprocess.run([sys.executable, '-B', str(SCRIPT), '--architecture', 'x64',
                                    '--output', str(output), '--archive', str(ARCHIVES['x64'])],
                                   cwd=self.root, capture_output=True, text=True)
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(json.loads(completed.stdout)['verifiedFiles'], 12)
        self.assertEqual((output / 'lima/share/doc/lima/notices/LIMA2.2.1-NOTICE.txt').read_bytes(),
                         (NOTICE_SOURCE / 'LIMA2.2.1-NOTICE.txt').read_bytes())


if __name__ == '__main__':
    unittest.main()
