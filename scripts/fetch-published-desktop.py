#!/usr/bin/env python3
"""Fetch one published installer and its original receipt, preserving evidence."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import quote


def api(endpoint):
    return json.loads(subprocess.check_output(['gh', 'api', endpoint]))


def digest(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def main():
    if os.environ.get('GITHUB_ACTIONS') != 'true':
        raise ValueError('This probe requires an ephemeral native CI runner')
    repository = os.environ['GITHUB_REPOSITORY']
    tag = os.environ['TIANPENG_RELEASE_TAG']
    platform = os.environ['BUILD_PLATFORM']
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository):
        raise ValueError('Invalid repository')
    if not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+-desktop\.[0-9]+', tag):
        raise ValueError('Invalid development release tag')
    suffixes = {
        'win32-x64': 'win-x64-development.exe',
        'darwin-arm64': 'mac-arm64-development.dmg',
        'darwin-x64': 'mac-x64-development.dmg',
    }
    if platform not in suffixes:
        raise ValueError('Unsupported native platform')
    root = Path(os.environ['PROBE_ROOT'])
    parent = Path(os.environ['RUNNER_TEMP']).resolve(strict=True)
    if root.parent.resolve(strict=True) != parent or root.exists():
        raise ValueError('Probe root must be a fresh direct child of RUNNER_TEMP')
    root.mkdir(mode=0o700)
    artifacts = root / 'witnesses'
    artifacts.mkdir(mode=0o700)
    source = Path(sys.argv[1]).resolve(strict=True)
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=source, text=True).strip()
    release = api(f'repos/{repository}/releases/tags/{quote(tag, safe="")}')
    if (release['tag_name'], release['draft'], release['prerelease'], release['target_commitish']) != (tag, False, True, commit):
        raise ValueError('Published preview does not match the immutable source checkout')
    (artifacts / 'release-before.json').write_text(json.dumps(release, indent=2) + '\n')
    names = [f'Tianpeng-{tag[1:]}-{suffixes[platform]}', f'verification-{platform}.json']
    selected = []
    for name in names:
        matches = [item for item in release['assets'] if item['name'] == name]
        if len(matches) != 1:
            raise ValueError('Expected one uniquely named published asset')
        asset = matches[0]
        if asset['state'] != 'uploaded' or not re.fullmatch(r'sha256:[0-9a-f]{64}', asset.get('digest', '')):
            raise ValueError('Published asset requires a server SHA-256')
        path = root / name
        with path.open('xb') as out:
            subprocess.run(['gh', 'api', '-H', 'Accept: application/octet-stream',
                            f'repos/{repository}/releases/assets/{asset["id"]}'], stdout=out, check=True, timeout=900)
        if path.stat().st_size != asset['size'] or 'sha256:' + digest(path) != asset['digest']:
            raise ValueError('Downloaded asset does not match server size/digest')
        selected.append(asset)
    receipt = json.loads((root / names[1]).read_text())
    installer = selected[0]
    if (receipt['sourceCommit'], receipt['releaseTag'], receipt['platform'], receipt['asset'], receipt['sha256'], receipt['bytes']) != (
            commit, tag, platform, installer['name'], installer['digest'][7:], installer['size']):
        raise ValueError('Original native package receipt does not bind this source and installer')
    after = api(f'repos/{repository}/releases/{release["id"]}')
    if (after['tag_name'], after['target_commitish'], after['draft'], after['prerelease']) != (tag, commit, False, True):
        raise ValueError('Release changed during download')
    for asset in selected:
        matches = [item for item in after['assets'] if item['id'] == asset['id']]
        keys = ('id', 'name', 'size', 'digest', 'state')
        if len(matches) != 1 or any(matches[0][key] != asset[key] for key in keys):
            raise ValueError('Published asset identity changed during download')
    (artifacts / 'download-binding.json').write_text(json.dumps({
        'releaseId': release['id'], 'tag': tag, 'sourceCommit': commit,
        'platform': platform, 'assets': selected,
        'serverDigestsMatchedAfterDownload': True,
        'originalNativeReceiptMatched': True,
    }, indent=2) + '\n')
    (artifacts / 'original-package-receipt.json').write_bytes((root / names[1]).read_bytes())
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
        out.write(f'installer={root / names[0]}\noriginal_receipt={root / names[1]}\n')
        out.write(f'installer_sha256={installer["digest"][7:]}\n')
        out.write(f'app_directory={root / "installed" / "Tianpeng.app" if platform.startswith("darwin") else root / "installed"}\n')
        out.write(f'witnesses={artifacts}\n')
    print(f'Published {tag} {platform}: two assets downloaded and bound to {commit}')


if __name__ == '__main__':
    main()
