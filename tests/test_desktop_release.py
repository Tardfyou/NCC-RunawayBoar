"""Isolated Git/fake-gh and loopback HTTP checks; never publish real assets."""

import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest import mock


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "desktop-release.py"
TAG = "v0.1.0-desktop.3"
REPOSITORY = "fixture/desktop"
FAKE_GH = r'''#!/usr/bin/env python3
import hashlib,json,os,sys
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
state_path=Path(os.environ['NCC_RELEASE_FAKE_STATE'])
state=json.loads(state_path.read_text())
args=sys.argv[1:]
assert args[0]=='api',args
endpoint=args[1]
method=args[args.index('--method')+1] if '--method' in args else 'GET'
assert args[args.index('--hostname')+1]=='github.com'
state['calls'].append({'method':method,'endpoint':endpoint,'args':args})
path=urlsplit(endpoint).path if endpoint.startswith('https://') else endpoint.split('?')[0]
prefix='repos/fixture/desktop/'
path=path.removeprefix('/')
assert path.startswith(prefix),path
route=path.removeprefix(prefix)
def save():state_path.write_text(json.dumps(state))
def fail():save();sys.exit(1)
value=None
if method=='GET':
 if route.startswith('releases/tags/'):fail() # GitHub never exposes drafts through this endpoint.
 elif route=='releases':
  query=parse_qs(urlsplit(endpoint).query)
  page=int(query.get('page',['1'])[0]);values=state.get('listed_releases',[state['release']]);value=values[(page-1)*100:page*100]
 elif route=='releases/'+str(state['release']['id']):value=state['release']
 elif route=='git/ref/tags/'+state['tag']:value={'ref':'refs/tags/'+state['tag'],'object':state['ref']}
 elif route=='git/tags/'+state['annotation']:value={'sha':state['annotation'],'object':{'type':'commit','sha':state['commit']}}
 elif route=='releases/'+str(state['release']['id'])+'/assets':
  query=parse_qs(urlsplit(endpoint).query)
  page=int(query.get('page',['1'])[0]);value=state['assets'][(page-1)*100:page*100]
 elif route.startswith('releases/assets/'):
  asset_id=int(route.rsplit('/',1)[1]);value=next((asset for asset in state['assets'] if asset['id']==asset_id),None)
 else:fail()
elif method=='POST' and route=='releases/'+str(state['release']['id'])+'/assets':
 assert endpoint.startswith('https://uploads.github.com/'),endpoint
 assert '--input' in args and args[args.index('--input')+1]=='-'
 assert 'Content-Type: application/octet-stream' in args
 name=parse_qs(urlsplit(endpoint).query)['name'][0]
 if any(asset['name']==name for asset in state['assets']):fail()
 content=sys.stdin.buffer.read()
 assert 'Content-Length: '+str(len(content)) in args
 if state.get('fail_upload'):
  print('gh: secret-token-fixture https://private.example.invalid/path (HTTP 411)',file=sys.stderr);fail()
 value={'id':300+len(state['assets']),'name':name,'size':len(content),'state':'uploaded',
  'digest':'sha256:'+hashlib.sha256(content).hexdigest(),'browser_download_url':'https://example.invalid/'+name}
 if state.get('bad_digest'):value['digest']='sha256:'+'0'*64
 state['assets'].append(value)
 if state.get('publish_during_upload'):state['release']['draft']=False
 if state.get('move_tag_during_upload'):state['ref']={'type':'commit','sha':'f'*40}
 if state.get('change_release_during_upload'):state['release']['id']=99
 if state.get('change_source_during_upload'):Path(state['change_source_during_upload']).write_bytes(b'changed during upload')
else:
 raise AssertionError('Unexpected mutation: '+method+' '+endpoint)
if value is None:fail()
save();print(json.dumps(value))
'''


class DesktopReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="desktop-release-test-")
        self.root = Path(self.temporary.name).resolve()
        self.repository = self.root / "checkout"
        self.repository.mkdir()
        self.git("init", "-q")
        self.git("config", "user.email", "release-fixture@example.invalid")
        self.git("config", "user.name", "Release Fixture")
        (self.repository / "README.md").write_text("Frozen source fixture\n")
        self.git("add", "README.md")
        self.git("commit", "-qm", "Freeze release fixture")
        self.commit = self.git("rev-parse", "HEAD").strip()
        self.binary_directory = self.root / "bin"
        self.binary_directory.mkdir()
        fake = self.binary_directory / "gh"
        fake.write_text(FAKE_GH)
        fake.chmod(0o755)
        if os.name == "nt":
            implementation = self.binary_directory / "fake-gh.py"
            implementation.write_text(FAKE_GH)
            (self.binary_directory / "gh.cmd").write_text(f'@"{sys.executable}" "{implementation}" %*\r\n')
        self.state_path = self.root / "remote.json"
        self.state = {
            "tag": TAG,
            "commit": self.commit,
            "annotation": "a" * 40,
            "ref": {"type": "tag", "sha": "a" * 40},
            "release": {"id": 17, "tag_name": TAG, "draft": True},
            "assets": [],
            "calls": [],
        }
        self.save()
        self.environment = {
            **os.environ,
            "PATH": str(self.binary_directory) + os.pathsep + os.environ["PATH"],
            "NCC_RELEASE_FAKE_STATE": str(self.state_path),
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        self.asset = self.root / "Tianpeng-fixture.exe"
        self.asset.write_bytes(b"A complete fixture package, not an executable.\x00\xff")

    def tearDown(self):
        self.temporary.cleanup()

    def git(self, *arguments):
        return subprocess.check_output(["git", "-C", str(self.repository), *arguments], text=True)

    def save(self):
        self.state_path.write_text(json.dumps(self.state))

    def remote(self):
        return json.loads(self.state_path.read_text())

    def run_cli(self, command=None, *arguments, expected=True):
        invocation = [sys.executable, "-B", str(SCRIPT)]
        if command is not None:
            invocation += [command, "--repository", REPOSITORY, "--tag", TAG]
            if command != "resolve":
                invocation += ["--expected-commit", self.commit]
        invocation += list(map(str, arguments))
        result = subprocess.run(invocation, cwd=self.repository, env=self.environment, capture_output=True, text=True, timeout=20)
        if expected:
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0, result.stdout)
        return result

    def assert_no_upload(self):
        self.assertTrue(all(call["method"] == "GET" for call in self.remote()["calls"]))

    def test_material_tag_upload_keeps_the_same_source_draft_and_no_replace_guards(self):
        material_tag = "v0.1.0-desktop-materials.8"
        self.state["tag"] = material_tag
        self.state["release"]["tag_name"] = material_tag
        self.save()
        self.git("tag", "-a", material_tag, "-m", "Frozen build materials")
        with mock.patch(__name__ + ".TAG", material_tag):
            result = json.loads(self.run_cli("upload", "--expected-release-id", "17", self.asset).stdout)
            self.assertEqual(result["tag"], material_tag)
            self.assertEqual(result["commit"], self.commit)
            self.assertEqual(result["releaseId"], 17)
            self.assertTrue(result["draft"])
            self.run_cli("upload", "--expected-release-id", "17", self.asset, expected=False)
        self.assertEqual(sum(call["method"] == "POST" for call in self.remote()["calls"]), 1)
        self.assertEqual(self.remote()["assets"][0]["digest"], "sha256:" + hashlib.sha256(self.asset.read_bytes()).hexdigest())

    def test_no_arguments_only_show_help_despite_environment(self):
        self.environment.update({"GITHUB_REPOSITORY": REPOSITORY, "RELEASE_TAG": TAG})
        result = self.run_cli()
        self.assertIn("usage:", result.stdout)
        self.assertEqual(self.remote()["calls"], [])

    def test_resolve_and_preflight_are_read_only_and_peel_annotated_tags(self):
        output = self.root / "github-output"
        output.write_text("existing=value\n")
        result = json.loads(self.run_cli("resolve", "--github-output", output).stdout)
        self.assertEqual((result["commit"], result["releaseId"]), (self.commit, 17))
        self.assertEqual(output.read_text(), f"existing=value\ncommit={self.commit}\nrelease_id=17\n")
        self.assertEqual(json.loads(self.run_cli("preflight").stdout)["commit"], self.commit)
        self.assert_no_upload()
        self.assertFalse(any("/releases/tags/" in call["endpoint"] for call in self.remote()["calls"]))

    def test_draft_resolution_pages_release_listing_and_requires_a_unique_exact_tag(self):
        self.state["listed_releases"] = [
            {"id": 1000 + index, "tag_name": TAG + "-different-" + str(index), "draft": True}
            for index in range(100)
        ] + [self.state["release"]]
        self.save()
        self.assertEqual(json.loads(self.run_cli("resolve").stdout)["releaseId"], 17)
        self.assertTrue(any("/releases?per_page=100&page=2" in call["endpoint"] for call in self.remote()["calls"]))
        self.state["listed_releases"].append({"id": 18, "tag_name": TAG, "draft": True})
        self.save()
        self.assertIn("unique release", self.run_cli("preflight", "--expected-release-id", 17, expected=False).stderr)
        self.state["listed_releases"] = [{"id": 18, "tag_name": TAG + "-different", "draft": True}]
        self.save()
        self.assertIn("exact requested tag", self.run_cli("resolve", expected=False).stderr)
        self.assert_no_upload()

    def test_release_listing_and_fixed_id_object_must_agree(self):
        self.state["listed_releases"] = [dict(self.state["release"])]
        self.state["release"]["draft"] = False
        self.save()
        self.assertIn("published", self.run_cli("preflight", "--expected-release-id", 17, expected=False).stderr)
        self.assert_no_upload()

    def test_upload_reads_the_verified_file_object_and_checks_server_digest(self):
        second = self.root / "verification.json"
        second.write_bytes(b'{"developmentOnly":true}\n')
        result = json.loads(self.run_cli("upload", self.asset, second).stdout)
        self.assertEqual(len(result["uploaded"]), 2)
        self.assertEqual(result["uploaded"][0]["sha256"], hashlib.sha256(self.asset.read_bytes()).hexdigest())
        self.assertEqual(result["uploaded"][0]["size"], self.asset.stat().st_size)
        calls = self.remote()["calls"]
        writes = [call for call in calls if call["method"] != "GET"]
        self.assertEqual(len(writes), 2)
        for call in writes:
            self.assertEqual(call["method"], "POST")
            self.assertTrue(call["endpoint"].startswith("https://uploads.github.com/repos/fixture/desktop/releases/17/assets?name="))
            self.assertNotIn("--clobber", call["args"])
        self.assertIn("no atomic", result["atomicity"])

    def test_published_release_tag_movement_and_wrong_checkout_are_refused(self):
        self.state["release"]["draft"] = False
        self.save()
        self.assertIn("published", self.run_cli("upload", self.asset, expected=False).stderr)
        self.assert_no_upload()
        self.state["release"]["draft"] = True
        self.state["ref"] = {"type": "commit", "sha": "b" * 40}
        self.save()
        self.assertIn("tag moved", self.run_cli("preflight", expected=False).stderr)
        self.assert_no_upload()
        self.state["ref"] = {"type": "commit", "sha": self.commit}
        self.save()
        result = self.run_cli("preflight", "--expected-commit", "c" * 40, expected=False)
        self.assertIn("HEAD differs", result.stderr)
        self.assert_no_upload()

    def test_existing_asset_is_refused_even_beyond_the_first_page(self):
        self.state["assets"] = [{"id": 1000 + i, "name": "other-" + str(i)} for i in range(100)]
        self.state["assets"].append({"id": 1101, "name": self.asset.name})
        self.save()
        self.assertIn("already exists", self.run_cli("upload", self.asset, expected=False).stderr)
        self.assert_no_upload()
        self.assertTrue(any("page=2" in call["endpoint"] for call in self.remote()["calls"]))

    def test_recreated_release_is_refused_against_the_resolved_release_id(self):
        resolved = json.loads(self.run_cli("resolve").stdout)
        self.assertEqual(resolved["releaseId"], 17)
        self.state["release"]["id"] = 99
        self.save()
        for command, files in (("preflight", ()), ("upload", (self.asset,))):
            result = self.run_cli(command, "--expected-release-id", resolved["releaseId"], *files, expected=False)
            self.assertIn("Release ID changed", result.stderr)
        self.assert_no_upload()

    def test_explicit_release_id_is_checked_on_success_and_must_be_positive(self):
        self.assertEqual(json.loads(self.run_cli("preflight", "--expected-release-id", 17).stdout)["releaseId"], 17)
        result = json.loads(self.run_cli("upload", "--expected-release-id", 17, self.asset).stdout)
        self.assertEqual(result["releaseId"], 17)
        before = len(self.remote()["calls"])
        self.run_cli("preflight", "--expected-release-id", 0, expected=False)
        self.assertEqual(len(self.remote()["calls"]), before)

    def test_duplicate_basenames_missing_files_links_and_dirty_checkout_are_refused(self):
        other = self.root / "other"
        other.mkdir()
        duplicate = other / self.asset.name
        duplicate.write_bytes(b"other package")
        self.assertIn("Duplicate", self.run_cli("upload", self.asset, duplicate, expected=False).stderr)
        self.run_cli("upload", self.root / "missing", expected=False)
        self.run_cli("upload", other, expected=False)
        if hasattr(os, "symlink"):
            linked = self.root / "linked.exe"
            try:
                linked.symlink_to(self.asset)
            except OSError:
                pass
            else:
                self.run_cli("upload", linked, expected=False)
        hard_link = self.root / "hard-link.exe"
        os.link(self.asset, hard_link)
        self.run_cli("upload", self.asset, expected=False)
        hard_link.unlink()
        (self.repository / "untracked.ts").write_text("// New source must be committed.\n")
        self.assertIn("untracked changes", self.run_cli("preflight", expected=False).stderr)
        self.assert_no_upload()

    def test_a_race_after_upload_fails_and_preserves_the_uploaded_asset(self):
        for flag, message in (
            ("publish_during_upload", "published"),
            ("move_tag_during_upload", "tag moved"),
            ("change_release_during_upload", "Release ID changed"),
        ):
            with self.subTest(flag=flag):
                self.state.update({"calls": [], "assets": [], "ref": {"type": "commit", "sha": self.commit}})
                self.state["release"] = {"id": 17, "tag_name": TAG, "draft": True}
                for key in ("publish_during_upload", "move_tag_during_upload", "change_release_during_upload"):
                    self.state.pop(key, None)
                self.state[flag] = True
                self.save()
                result = self.run_cli("upload", self.asset, expected=False)
                self.assertIn(message, result.stderr)
                remote = self.remote()
                self.assertEqual(len(remote["assets"]), 1)
                self.assertEqual([call["method"] for call in remote["calls"] if call["method"] != "GET"], ["POST"])

    def test_server_digest_and_source_changes_are_refused_without_deleting_assets(self):
        self.state["bad_digest"] = True
        self.save()
        self.assertIn("SHA-256 differs", self.run_cli("upload", self.asset, expected=False).stderr)
        self.assertEqual(len(self.remote()["assets"]), 1)
        self.state.pop("bad_digest")
        self.state.update({"assets": [], "calls": [], "change_source_during_upload": str(self.asset)})
        self.save()
        self.assertIn("Asset changed", self.run_cli("upload", self.asset, expected=False).stderr)
        self.assertEqual(len(self.remote()["assets"]), 1)
        self.assertEqual([call["method"] for call in self.remote()["calls"] if call["method"] != "GET"], ["POST"])

    def test_failed_upload_reports_only_the_http_status_and_never_retries(self):
        self.state["fail_upload"] = True
        self.save()
        result = self.run_cli("upload", self.asset, expected=False)
        self.assertIn("HTTP 411", result.stderr)
        self.assertIn("outcome is unknown", result.stderr)
        self.assertNotIn("secret-token-fixture", result.stderr)
        self.assertNotIn("private.example.invalid", result.stderr)
        self.assertEqual(self.remote()["assets"], [])
        self.assertEqual([call["method"] for call in self.remote()["calls"] if call["method"] != "GET"], ["POST"])

    def test_real_gh_upload_sends_the_verified_file_with_a_length_and_no_chunking(self):
        self.assertIsNotNone(shutil.which("gh"), "The loopback transport regression requires the real GitHub CLI.")
        received = []

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *_arguments):
                pass

            def do_POST(self):
                length = self.headers.get("Content-Length")
                received.append({"length": length, "encoding": self.headers.get("Transfer-Encoding")})
                status = 200 if length is not None else 411
                content = self.rfile.read(int(length)) if length is not None else b""
                received[-1]["content"] = content
                payload = json.dumps({"size": len(content), "sha256": hashlib.sha256(content).hexdigest()}).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("Connection", "close")
                self.end_headers()
                self.wfile.write(payload)
                self.close_connection = True

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.daemon_threads = True
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        config = self.root / "empty-gh-config"
        config.mkdir()
        implementation = runpy.run_path(str(SCRIPT), run_name="desktop_release_transport_fixture")
        source = implementation["Asset"].open(self.asset)
        try:
            with mock.patch.dict(os.environ, {
                "GH_TOKEN": "loopback-fixture-token", "GITHUB_TOKEN": "loopback-fixture-token",
                "GH_CONFIG_DIR": str(config), "GH_PROMPT_DISABLED": "1",
                "HTTP_PROXY": "", "HTTPS_PROXY": "", "ALL_PROXY": "",
                "NO_PROXY": "127.0.0.1,localhost",
            }):
                response = implementation["api"](
                    f"http://127.0.0.1:{server.server_port}/asset", method="POST", source=source.descriptor,
                )
            source.verify()
            self.assertEqual(response, {"size": source.size, "sha256": source.sha256})
            self.assertEqual(received, [{"length": str(source.size), "encoding": None, "content": self.asset.read_bytes()}])
        finally:
            source.close()
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

    def test_windows_executable_mode_inference_preserves_both_complete_snapshots(self):
        implementation = runpy.run_path(str(SCRIPT), run_name="desktop_release_identity_fixture")
        original_lstat = Path.lstat
        original_fstat = os.fstat
        changes = {}

        def path_stat(path):
            info = original_lstat(path)
            if path != self.asset:
                return info
            values = {name: getattr(info, name) for name in (
                "st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns",
            )}
            values["st_file_attributes"] = getattr(info, "st_file_attributes", 0)
            values["st_birthtime_ns"] = getattr(info, "st_birthtime_ns", info.st_ctime_ns)
            values["st_mode"] |= 0o111
            values.update(changes)
            return SimpleNamespace(**values)

        def handle_stat(descriptor):
            info = original_fstat(descriptor)
            values = {name: getattr(info, name) for name in (
                "st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns",
            )}
            values["st_birthtime_ns"] = getattr(info, "st_birthtime_ns", info.st_ctime_ns)
            return SimpleNamespace(**values)

        with mock.patch.object(sys, "platform", "win32"), mock.patch.object(Path, "lstat", path_stat), mock.patch.object(os, "fstat", handle_stat):
            source = implementation["Asset"].open(self.asset)
            try:
                source.verify()
                initial = path_stat(self.asset)
                for field, value in (
                    ("st_mode", initial.st_mode ^ 0o200),
                    ("st_ino", initial.st_ino + 1),
                    ("st_dev", initial.st_dev + 1),
                    ("st_nlink", 2),
                    ("st_size", initial.st_size + 1),
                    ("st_mtime_ns", initial.st_mtime_ns + 1),
                    ("st_ctime_ns", initial.st_ctime_ns + 1),
                ):
                    with self.subTest(field=field):
                        changes[field] = value
                        with self.assertRaises(implementation["Refused"]):
                            source.verify()
                        changes.clear()
                handle_info = original_fstat(source.descriptor)
                handle_fields = {name: getattr(handle_info, name) for name in (
                    "st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns",
                )}
                handle_fields["st_birthtime_ns"] = getattr(handle_info, "st_birthtime_ns", handle_info.st_ctime_ns)
                handle_fields["st_mode"] ^= 0o200
                with mock.patch.object(os, "fstat", return_value=SimpleNamespace(**handle_fields)):
                    with self.assertRaises(implementation["Refused"]):
                        source.verify()
                changes["st_ino"] = initial.st_ino + 1
                with self.assertRaises(implementation["Refused"]):
                    implementation["Asset"].open(self.asset)
                changes.clear()
            finally:
                source.close()
        with mock.patch.object(sys, "platform", "linux"), mock.patch.object(Path, "lstat", path_stat):
            if not original_lstat(self.asset).st_mode & 0o111:
                with self.assertRaises(implementation["Refused"]):
                    implementation["Asset"].open(self.asset)

    def test_windows_creation_time_matches_across_queries_without_losing_change_time_guards(self):
        implementation = runpy.run_path(str(SCRIPT), run_name="desktop_release_windows_time_fixture")
        original_lstat, original_fstat = Path.lstat, os.fstat
        path_changes, handle_changes = {}, {}
        missing = set()

        for extension in (".exe", ".dmg"):
            with self.subTest(extension=extension):
                target = self.root / ("time-fixture" + extension)
                target.write_bytes(self.asset.read_bytes())
                creation = original_lstat(target).st_ctime_ns

                def fields(info):
                    return {name: getattr(info, name) for name in (
                        "st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns",
                    )}

                def path_stat(path):
                    info = original_lstat(path)
                    if path != target:
                        return info
                    values = fields(info)
                    values["st_birthtime_ns"] = creation
                    values["st_ctime_ns"] = creation
                    if extension == ".exe":
                        values["st_mode"] |= 0o111
                    values.update(path_changes)
                    if "path" in missing:
                        values.pop("st_birthtime_ns")
                    return SimpleNamespace(**values)

                def handle_stat(descriptor):
                    values = fields(original_fstat(descriptor))
                    values["st_birthtime_ns"] = creation
                    values["st_ctime_ns"] = creation + 100
                    values.update(handle_changes)
                    if "handle" in missing:
                        values.pop("st_birthtime_ns")
                    return SimpleNamespace(**values)

                with mock.patch.object(sys, "platform", "win32"), mock.patch.object(Path, "lstat", path_stat), mock.patch.object(os, "fstat", handle_stat):
                    source = implementation["Asset"].open(target)
                    try:
                        source.verify()
                        self.assertNotEqual(source.path_snapshot[-1], source.snapshot[-1])
                        for changes, changed_time in ((path_changes, creation + 1), (handle_changes, creation + 101)):
                            changes["st_ctime_ns"] = changed_time
                            with self.assertRaises(implementation["Refused"]):
                                source.verify()
                            changes.clear()
                    finally:
                        source.close()
                    path_changes["st_birthtime_ns"] = creation + 1
                    with self.assertRaises(implementation["Refused"]):
                        implementation["Asset"].open(target)
                    path_changes.clear()
                    for query in ("path", "handle"):
                        missing.add(query)
                        with self.assertRaisesRegex(implementation["Refused"], "creation time is unavailable"):
                            implementation["Asset"].open(target)
                        missing.clear()

    def test_invalid_tag_and_implicit_or_missing_upload_arguments_do_nothing(self):
        self.assertIn("desktop.N", self.run_cli("resolve", "--tag", "v0.1.0", expected=False).stderr)
        self.run_cli("upload", expected=False)
        result = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), "upload", "--repository", REPOSITORY, "--tag", TAG, str(self.asset)],
            cwd=self.repository, env=self.environment, capture_output=True, text=True, timeout=20,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("--expected-commit", result.stderr)
        self.assertEqual(self.remote()["calls"], [])


if __name__ == "__main__":
    unittest.main()
