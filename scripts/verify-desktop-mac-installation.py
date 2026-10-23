#!/usr/bin/env python3
"""Copy the actual published DMG application before opening the installed copy."""
import datetime
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys


def main():
    if sys.platform != 'darwin' or os.environ.get('GITHUB_ACTIONS') != 'true':
        raise ValueError('This probe requires an ephemeral macOS CI runner')
    installer, destination, output = map(Path, sys.argv[1:4])
    root = Path(os.environ['PROBE_ROOT']).resolve(strict=True)
    if root.parent != Path(os.environ['RUNNER_TEMP']).resolve(strict=True):
        raise ValueError('Unexpected probe root')
    expected = root / 'installed' / 'Tianpeng.app'
    if destination != expected or destination.exists() or destination.parent.exists():
        raise ValueError('Installation requires a new dedicated destination')
    if installer.parent.resolve(strict=True) != root or installer.is_symlink():
        raise ValueError('Installer is outside the owned probe')
    mount = root / 'dmg-mount'
    mount.mkdir(mode=0o700)
    destination.parent.mkdir(mode=0o700)
    attached = False
    completed = False
    try:
        result = subprocess.check_output([
            '/usr/bin/hdiutil', 'attach', '-readonly', '-nobrowse', '-plist',
            '-mountpoint', str(mount), str(installer),
        ], timeout=120)
        attached = True
        info = plistlib.loads(result)
        mounted = [item for item in info['system-entities'] if item.get('mount-point') == str(mount)]
        if len(mounted) != 1:
            raise ValueError('DMG did not mount at the requested owned location')
        apps = [item for item in mount.iterdir() if item.suffix == '.app']
        if len(apps) != 1 or apps[0].name != 'Tianpeng.app' or apps[0].is_symlink():
            raise ValueError('DMG requires exactly the expected application bundle')
        subprocess.run(['/usr/bin/ditto', str(apps[0]), str(destination)], check=True, timeout=300)
        subprocess.run(['/usr/bin/codesign', '--verify', '--deep', '--strict', str(destination)], check=True, timeout=90)
        completed = True
    finally:
        if attached:
            subprocess.run(['/usr/bin/hdiutil', 'detach', str(mount)], check=True, timeout=120)
    if not completed or not destination.is_dir() or (mount.exists() and any(mount.iterdir())):
        raise ValueError('Installed copy or owned mount cleanup did not complete')
    output.write_text(json.dumps({
        'schemaVersion': 1,
        'recordedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'platform': sys.platform,
        'installer': installer.name,
        'installationMethod': 'read-only-published-DMG-mount-and-ditto-copy-to-new-private-directory',
        'applicationCopiedFromActualDmg': True,
        'originalCodeSignatureVerifiedAfterCopy': True,
        'ownedDmgDetachedBeforeApplicationLaunch': True,
        'finderDragAndDropVerified': False,
        'gatekeeperOrNotarizationVerified': False,
        'uninstallVerified': False,
        'fullProductAcceptancePassed': False,
    }, indent=2) + '\n')
    print('Actual DMG copied, signature verified, and owned volume detached')


if __name__ == '__main__':
    main()
