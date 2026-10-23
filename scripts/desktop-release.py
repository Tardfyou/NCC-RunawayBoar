#!/usr/bin/env python3
"""Bind desktop assets to an existing draft and an exact source commit.

There is no GitHub API transaction that locks a release, its tag and asset names.
Every upload is checked before and afterwards. A concurrent change or an unknown
upload outcome fails without overwriting, deleting, publishing or retrying an asset.
"""

import argparse
from contextlib import ExitStack
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time
from urllib.parse import quote


TAG = re.compile(r"v[0-9]+\.[0-9]+\.[0-9]+-desktop(?:-materials)?\.[0-9]+\Z")
REPOSITORY = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
ATOMICITY = (
    "GitHub has no atomic draft/tag/asset lock; each upload is checked before "
    "and after. Failures preserve any uploaded assets for inspection."
)
HTTP_ERRORS = {400, 401, 403, 404, 405, 408, 409, 410, 411, 412, 413, 415, 422, 429, 500, 501, 502, 503, 504}


class Refused(Exception):
    pass


def positive_id(value, description):
    if type(value) is not int or value <= 0:
        raise Refused("Invalid GitHub " + description)
    return value


def api(endpoint, method="GET", source=None):
    command = ["gh", "api", endpoint, "--hostname", "github.com", "--method", method]
    if source is not None:
        # gh cannot determine the size of --input -, even when stdin is a
        # verified regular-file descriptor. Release uploads require a length.
        command += [
            "--header", "Content-Type: application/octet-stream",
            "--header", f"Content-Length: {os.fstat(source).st_size}", "--input", "-",
        ]
    try:
        result = subprocess.run(
            command,
            stdin=source,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=1800 if source is not None else 60,
        )
    except subprocess.TimeoutExpired as error:
        detail = "Upload outcome is unknown; inspect the draft before retrying." if source is not None else "GitHub lookup timed out."
        raise Refused(detail) from error
    except OSError as error:
        raise Refused("GitHub CLI is unavailable.") from error
    if result.returncode:
        detail = "Upload failed or its outcome is unknown; inspect the draft before retrying." if source is not None else "GitHub lookup failed."
        if source is not None:
            # Never echo CLI diagnostics, response bodies, URLs or credentials.
            codes = re.findall(rb"\bHTTP ([45][0-9]{2})\b", result.stderr)
            if codes and int(codes[-1]) in HTTP_ERRORS:
                detail += f" HTTP {int(codes[-1])}."
        raise Refused(detail)
    try:
        return json.loads(result.stdout)
    except (ValueError, UnicodeError) as error:
        detail = (
            "Upload outcome is unknown because GitHub returned invalid JSON; inspect the draft before retrying."
            if source is not None else "GitHub returned an invalid JSON response."
        )
        raise Refused(detail) from error


def git_output(*arguments):
    result = subprocess.run(
        ["git", *arguments], stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False
    )
    if result.returncode:
        raise Refused("An accessible Git checkout is required.")
    return result.stdout.decode("utf-8").strip()


def check_checkout(expected):
    if git_output("rev-parse", "--verify", "HEAD^{commit}") != expected:
        raise Refused("Checkout HEAD differs from the expected commit.")
    if git_output("status", "--porcelain", "--untracked-files=all"):
        raise Refused("Checkout contains tracked or untracked changes; refusing source attribution.")


def checked_release(value, tag, release_id=None):
    if not isinstance(value, dict) or value.get("tag_name") != tag:
        raise Refused("Release tag differs from the requested tag.")
    current_id = positive_id(value.get("id"), "release ID")
    if release_id is not None and current_id != release_id:
        raise Refused("Release ID changed during the operation.")
    if value.get("draft") is not True:
        raise Refused("Release is published; only an existing draft may receive assets.")
    return current_id


def peeled_commit(repository, tag):
    ref = api(f"repos/{repository}/git/ref/tags/{quote(tag, safe='')}")
    if not isinstance(ref, dict) or ref.get("ref") != "refs/tags/" + tag:
        raise Refused("The exact release tag does not exist.")
    value = ref.get("object")
    seen = set()
    for _ in range(16):
        if not isinstance(value, dict):
            raise Refused("Invalid Git tag object.")
        digest = value.get("sha")
        if not isinstance(digest, str) or not COMMIT.fullmatch(digest) or digest in seen:
            raise Refused("Invalid or cyclic Git tag object.")
        if value.get("type") == "commit":
            return digest
        if value.get("type") != "tag":
            raise Refused("Release tag does not point to a commit.")
        seen.add(digest)
        annotated = api(f"repos/{repository}/git/tags/{digest}")
        if not isinstance(annotated, dict) or annotated.get("sha") != digest:
            raise Refused("Annotated tag identity changed.")
        value = annotated.get("object")
    raise Refused("Release tag nesting exceeds the supported limit.")


def release_assets(repository, release_id):
    result = []
    for page in range(1, 101):
        values = api(f"repos/{repository}/releases/{release_id}/assets?per_page=100&page={page}")
        if not isinstance(values, list) or len(values) > 100:
            raise Refused("Invalid release asset list.")
        if any(not isinstance(value, dict) or not isinstance(value.get("name"), str) for value in values):
            raise Refused("Invalid release asset entry.")
        result.extend(values)
        if len(values) < 100:
            return result
    raise Refused("Release asset listing exceeds the supported limit.")


def release_for_tag(repository, tag):
    # The tag lookup endpoint only exposes published releases. Authenticated
    # release listing is required to locate drafts, including their fixed IDs.
    matches = []
    for page in range(1, 101):
        values = api(f"repos/{repository}/releases?per_page=100&page={page}")
        if not isinstance(values, list) or len(values) > 100:
            raise Refused("Invalid GitHub release list.")
        if any(not isinstance(value, dict) or not isinstance(value.get("tag_name"), str) for value in values):
            raise Refused("Invalid GitHub release entry.")
        matches.extend(value for value in values if value["tag_name"] == tag)
        if len(matches) > 1:
            raise Refused("The requested tag does not identify a unique release object.")
        if len(values) < 100:
            if not matches:
                raise Refused("An existing release with the exact requested tag is required.")
            return matches[0]
    raise Refused("GitHub release listing exceeds the supported limit.")


def inspect_release(repository, tag, expected=None, release_id=None):
    if expected is not None:
        check_checkout(expected)
    by_tag = release_for_tag(repository, tag)
    current_id = checked_release(by_tag, tag, release_id)
    checked_release(api(f"repos/{repository}/releases/{current_id}"), tag, current_id)
    commit = peeled_commit(repository, tag)
    if expected is not None and commit != expected:
        raise Refused("Release tag moved or differs from the expected commit.")
    assets = release_assets(repository, current_id)
    if expected is not None:
        check_checkout(expected)
    return {
        "repository": repository,
        "tag": tag,
        "commit": commit,
        "releaseId": current_id,
        "draft": True,
        "assets": assets,
    }


def normalized_path(path):
    candidate = Path(path)
    if ".." in candidate.parts:
        raise Refused("Paths containing parent traversal are not accepted.")
    candidate = Path(os.path.abspath(candidate))
    for parent in reversed(candidate.parents):
        info = parent.lstat()
        if not stat.S_ISDIR(info.st_mode) or alias(info):
            raise Refused("Source or output directory contains a filesystem alias.")
    return candidate


def alias(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
    )


def identity(info):
    return (
        info.st_dev, info.st_ino, info.st_mode, info.st_nlink,
        info.st_size, info.st_mtime_ns, info.st_ctime_ns,
    )


def opened_identity(info, path):
    values = list(identity(info))
    if sys.platform == "win32":
        birthtime = getattr(info, "st_birthtime_ns", None)
        if type(birthtime) is not int or birthtime < 0:
            raise Refused("Windows file creation time is unavailable; refusing cross-query identity comparison.")
        # CPython 3.12 path stat reports creation time as ctime, while handle
        # stat reports change time. Compare creation time only across queries;
        # retain both original ctime values in their separate full snapshots.
        values[-1] = birthtime
        if path.suffix.lower() in {".exe", ".bat", ".cmd", ".com"}:
            # Path stat also infers execute bits from this extension.
            values[2] &= ~0o111
    return tuple(values)


def regular(info):
    if not stat.S_ISREG(info.st_mode) or alias(info) or info.st_nlink != 1:
        raise Refused("Asset and output paths must be ordinary single-link files.")


@dataclass
class Asset:
    path: Path
    descriptor: int
    path_snapshot: tuple
    snapshot: tuple
    size: int
    sha256: str

    @classmethod
    def open(cls, path):
        path = normalized_path(path)
        before = path.lstat()
        regular(before)
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
        descriptor = os.open(path, flags)
        try:
            actual = os.fstat(descriptor)
            regular(actual)
            if opened_identity(actual, path) != opened_identity(before, path):
                raise Refused("Asset changed while opening it.")
            asset = cls(path, descriptor, identity(before), identity(actual), actual.st_size, "")
            asset.sha256 = asset.hash()
            asset.check()
            return asset
        except BaseException:
            os.close(descriptor)
            raise

    def close(self):
        os.close(self.descriptor)

    def check(self):
        current = self.path.lstat()
        regular(current)
        if identity(current) != self.path_snapshot or identity(os.fstat(self.descriptor)) != self.snapshot:
            raise Refused("Asset changed after its snapshot was recorded.")

    def hash(self):
        os.lseek(self.descriptor, 0, os.SEEK_SET)
        digest = hashlib.sha256()
        while block := os.read(self.descriptor, 4 * 1024**2):
            digest.update(block)
        os.lseek(self.descriptor, 0, os.SEEK_SET)
        return digest.hexdigest()

    def verify(self):
        self.check()
        if self.hash() != self.sha256:
            raise Refused("Asset content differs from its recorded digest.")
        self.check()


def absent(assets, names):
    existing = {item["name"].casefold() for item in assets}
    if any(name.casefold() in existing for name in names):
        raise Refused("An asset with the requested name already exists; overwrite is prohibited.")


def verified_asset(repository, value, source):
    if not isinstance(value, dict):
        raise Refused("Invalid uploaded asset response.")
    asset_id = positive_id(value.get("id"), "asset ID")
    deadline = time.monotonic() + 30
    while True:
        remote = api(f"repos/{repository}/releases/assets/{asset_id}")
        if not isinstance(remote, dict) or remote.get("id") != asset_id:
            raise Refused("Uploaded asset ID changed.")
        if remote.get("name") != source.path.name or remote.get("state") != "uploaded" or type(remote.get("size")) is not int or remote.get("size") != source.size:
            raise Refused("Uploaded asset name, state or size differs from the local snapshot.")
        if remote.get("digest") == "sha256:" + source.sha256:
            return {
                "id": asset_id, "name": source.path.name, "size": source.size,
                "sha256": source.sha256, "url": remote.get("browser_download_url"),
            }
        if remote.get("digest") is not None or time.monotonic() >= deadline:
            raise Refused("GitHub asset SHA-256 differs or could not be verified.")
        time.sleep(1)


def append_output(path, commit, release_id):
    path = normalized_path(path)
    before = path.lstat()
    regular(before)
    descriptor = os.open(path, os.O_WRONLY | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0))
    try:
        if opened_identity(os.fstat(descriptor), path) != opened_identity(before, path):
            raise Refused("GitHub output file changed while opening it.")
        content = f"commit={commit}\nrelease_id={release_id}\n".encode("utf-8")
        while content:
            count = os.write(descriptor, content)
            if count <= 0:
                raise Refused("GitHub output file could not be written.")
            content = content[count:]
        os.fsync(descriptor)
        after = path.lstat()
        regular(after)
        if (after.st_dev, after.st_ino) != (before.st_dev, before.st_ino):
            raise Refused("GitHub output file identity changed.")
    finally:
        os.close(descriptor)


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    commands = result.add_subparsers(dest="command")
    for name in ("resolve", "preflight", "upload"):
        command = commands.add_parser(name)
        command.add_argument("--repository", required=True)
        command.add_argument("--tag", required=True)
        if name == "resolve":
            command.add_argument("--github-output", type=Path)
        else:
            command.add_argument("--expected-commit", required=True)
            command.add_argument("--expected-release-id", type=int)
        if name == "upload":
            command.add_argument("files", nargs="+", type=Path)
    return result


def main(arguments=None):
    cli = parser()
    args = cli.parse_args(arguments)
    if args.command is None:
        cli.print_help()
        return 0
    try:
        if not REPOSITORY.fullmatch(args.repository) or not TAG.fullmatch(args.tag) or len(args.tag) > 128:
            raise Refused("An explicit GitHub owner/repository and desktop.N or desktop-materials.N tag are required.")
        expected = getattr(args, "expected_commit", None)
        if expected is not None and not COMMIT.fullmatch(expected):
            raise Refused("Expected commit must be a full lowercase 40-character Git SHA.")
        expected_release_id = getattr(args, "expected_release_id", None)
        if expected_release_id is not None:
            positive_id(expected_release_id, "expected release ID")
        if args.command != "upload":
            observed = inspect_release(args.repository, args.tag, expected, expected_release_id)
            if args.command == "resolve" and args.github_output is not None:
                append_output(args.github_output, observed["commit"], observed["releaseId"])
            observed.pop("assets")
            observed["atomicity"] = ATOMICITY
            print(json.dumps(observed, sort_keys=True))
            return 0
        with ExitStack() as stack:
            assets = []
            names = []
            for path in args.files:
                name = path.name
                if not name or len(name.encode("utf-8")) > 255 or any(ord(char) < 32 or char in "/\\" for char in name) or name.endswith((" ", ".")):
                    raise Refused("Invalid release asset basename.")
                if name.casefold() in {item.casefold() for item in names}:
                    raise Refused("Duplicate release asset basenames are prohibited.")
                asset = Asset.open(path)
                stack.callback(asset.close)
                assets.append(asset)
                names.append(name)
            initial = inspect_release(args.repository, args.tag, expected, expected_release_id)
            absent(initial["assets"], names)
            uploaded = []
            for index, asset in enumerate(assets):
                asset.verify()
                observed = inspect_release(args.repository, args.tag, expected, initial["releaseId"])
                absent(observed["assets"], names[index:])
                print("Uploading verified asset " + asset.path.name, file=sys.stderr)
                value = api(
                    f"https://uploads.github.com/repos/{args.repository}/releases/{initial['releaseId']}/assets?name={quote(asset.path.name, safe='')}",
                    method="POST", source=asset.descriptor,
                )
                asset.verify()
                inspect_release(args.repository, args.tag, expected, initial["releaseId"])
                uploaded.append(verified_asset(args.repository, value, asset))
            final = inspect_release(args.repository, args.tag, expected, initial["releaseId"])
            for source, receipt in zip(assets, uploaded):
                source.verify()
                verified_asset(args.repository, receipt, source)
            inspect_release(args.repository, args.tag, expected, initial["releaseId"])
            final.pop("assets")
            final["uploaded"] = uploaded
            final["atomicity"] = ATOMICITY
            print(json.dumps(final, sort_keys=True))
        return 0
    except (Refused, OSError, ValueError, UnicodeError) as error:
        print("Desktop release refused: " + str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
