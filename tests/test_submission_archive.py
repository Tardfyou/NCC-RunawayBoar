import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('submission_archive_builder', ROOT / 'scripts/build-submission-archive.py')
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)
REBUILDER_SPEC = importlib.util.spec_from_file_location('submission_archive_rebuilder', ROOT / 'scripts/rebuild-submission-archive.py')
REBUILDER = importlib.util.module_from_spec(REBUILDER_SPEC)
REBUILDER_SPEC.loader.exec_module(REBUILDER)


class SubmissionArchiveTests(unittest.TestCase):
    def test_archive_bytes_are_deterministic(self):
        payload = {'README.md': (b'candidate\n', 0o644), 'scripts/run.py': (b'print(1)\n', 0o755)}
        first = BUILDER.archive_bytes(payload)
        second = BUILDER.archive_bytes(payload)
        self.assertEqual(first, second)
        self.assertEqual(gzip.decompress(first), gzip.decompress(second))

    def test_archive_paths_reject_traversal_and_platform_separators(self):
        for value in ('../secret', '/etc/passwd', 'docs/../../secret', 'docs\\secret', ''):
            with self.subTest(path=value), self.assertRaises(ValueError):
                BUILDER.safe_relative_path(value)

    def test_credentials_and_runtime_outputs_are_excluded(self):
        for value in ('.env', 'reports/evidence/events.sqlite', 'reports/run-12345678-1234-1234-1234-123456789abc/output.json',
            'submission/2026-10-22/NCC-RunawayBoar-2026-10-22-submission.tar.gz'):
            with self.subTest(path=value):
                self.assertIsNotNone(BUILDER.exclusion_reason(BUILDER.safe_relative_path(value)))

    def test_links_to_outer_archive_are_rewritten_to_repository_artifact(self):
        path = BUILDER.OUTPUT_DIR / 'README.md'
        text = '[download](NCC-RunawayBoar-2026-10-22-submission.tar.gz)'
        rewritten, count, omitted = BUILDER.rewrite_unavailable_links(path, text)
        self.assertEqual(count, 1)
        self.assertEqual(omitted, 0)
        self.assertIn('https://github.com/Tardfyou/NCC-RunawayBoar/blob/main/submission/2026-10-22/', rewritten)
        self.assertNotIn('](NCC-RunawayBoar-2026-10-22-submission.tar.gz)', rewritten)

    def test_markdown_closure_redacts_untracked_or_ignored_targets(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            readme = root / 'README.md'
            secret = root / 'workspace' / 'local.txt'
            readme.write_text('[local](workspace/local.txt)\n', encoding='utf8')
            secret.parent.mkdir()
            secret.write_text('local-only\n', encoding='utf8')
            payload, _, redacted = BUILDER.collect_payload([readme], root)
            self.assertEqual(set(payload), {'README.md'})
            self.assertEqual(redacted, 1)
            self.assertIn(b'local generated evidence omitted from archive', payload['README.md'][0])

    def test_markdown_closure_redacts_missing_untracked_targets(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            readme = root / 'README.md'
            readme.write_text('[local evidence](reports/generated/results.json)\n', encoding='utf8')
            payload, _, redacted = BUILDER.collect_payload([readme], root)
            self.assertEqual(set(payload), {'README.md'})
            self.assertEqual(redacted, 1)
            self.assertIn(b'[local evidence] (local generated evidence omitted from archive)', payload['README.md'][0])

    def test_markdown_closure_rejects_symlinked_parent_directories(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            root = base / 'repo'
            outside = base / 'outside'
            root.mkdir()
            outside.mkdir()
            readme = root / 'README.md'
            readme.write_text('[local](linked/secret.txt)\n', encoding='utf8')
            (outside / 'secret.txt').write_text('private\n', encoding='utf8')
            (root / 'linked').symlink_to(outside, target_is_directory=True)
            with self.assertRaisesRegex(ValueError, 'symlink path component'):
                BUILDER.collect_payload([readme, root / 'linked' / 'secret.txt'], root)

    def test_markdown_directory_links_are_valid_when_tracked_files_exist_below(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            readme = root / 'README.md'
            source = root / 'src' / 'index.ts'
            readme.write_text('[source](src)\n', encoding='utf8')
            source.parent.mkdir()
            source.write_text('export {};\n', encoding='utf8')
            payload, _, redacted = BUILDER.collect_payload([readme, source], root)
            self.assertIn('src/index.ts', payload)
            self.assertEqual(redacted, 0)

    def test_sensitive_payload_scan_rejects_private_key_names_and_content(self):
        with self.assertRaisesRegex(ValueError, 'private-key filename'):
            BUILDER.scan_sensitive_payload({'keys/id_ed25519': (b'not a key', 0o600)})
        with self.assertRaisesRegex(ValueError, 'private credential material'):
            marker = b'-----BEGIN OPENSSH ' + b'PRIVATE KEY-----'
            BUILDER.scan_sensitive_payload({'docs/key.txt': (marker, 0o644)})

    def test_builder_rejects_symlinked_output_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            output_dir = root / 'submission'
            output_dir.mkdir()
            outside = root / 'outside.txt'
            outside.write_text('keep\n', encoding='utf8')
            link = output_dir / 'archive.tar.gz'
            link.symlink_to(outside)
            with mock.patch.object(BUILDER, 'ROOT', root), \
                    mock.patch.object(BUILDER, 'OUTPUT_DIR', output_dir), \
                    mock.patch.object(BUILDER, 'GENERATED_OUTPUTS', {link}):
                with self.assertRaisesRegex(ValueError, 'symlink path component'):
                    BUILDER.validate_output_paths()
            self.assertEqual(outside.read_text(encoding='utf8'), 'keep\n')

    def test_rebuilder_rejects_symlinked_member_parent(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            root = base / 'package'
            outside = base / 'outside'
            root.mkdir()
            outside.mkdir()
            secret = outside / 'secret.txt'
            secret.write_text('outside\n', encoding='utf8')
            (root / 'linked').symlink_to(outside, target_is_directory=True)
            content = secret.read_bytes()
            manifest = {
                'schemaVersion': 1,
                'manifestSelfHashExcluded': True,
                'files': [{'path': 'linked/secret.txt', 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest(), 'mode': '0o644'}],
            }
            (root / 'PACKAGE-MANIFEST.json').write_text(json.dumps(manifest), encoding='utf8')
            with self.assertRaisesRegex(ValueError, 'symlink package path component'):
                REBUILDER.rebuild(root, base / 'rebuilt.tar.gz')

    def test_rebuilder_refuses_symlinked_output(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            root = base / 'package'
            root.mkdir()
            manifest = {'schemaVersion': 1, 'manifestSelfHashExcluded': True, 'files': []}
            (root / 'PACKAGE-MANIFEST.json').write_text(json.dumps(manifest), encoding='utf8')
            outside = base / 'outside.tar.gz'
            outside.write_bytes(b'unchanged')
            output = base / 'rebuilt.tar.gz'
            output.symlink_to(outside)
            with self.assertRaisesRegex(ValueError, 'symlink output path component'):
                REBUILDER.rebuild(root, output)
            self.assertEqual(outside.read_bytes(), b'unchanged')


if __name__ == '__main__':
    unittest.main()
