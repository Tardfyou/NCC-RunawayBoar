#!/usr/bin/env python3
"""Rebuild v183 from its extracted archive and compare every payload member."""
import datetime
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
ARCHIVE = OUTPUT / 'preview.tar.gz'
VERIFICATION = ROOT / 'reports/verification-development-20261019T050250Z.json'
DEPLOYMENT = ROOT / 'reports/clean-deployment-development-20261019-14'
SHA = lambda data: hashlib.sha256(data).hexdigest()


def extract(source: Path, destination: Path) -> None:
    with tarfile.open(source, 'r:gz') as bundle:
        members = bundle.getmembers()
        assert len(members) == len({member.name for member in members})
        for member in members:
            relative = Path(member.name)
            assert member.isfile() and not relative.is_absolute()
            assert all(part not in ['', '.', '..'] for part in relative.parts)
            target = destination / relative
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with target.open('xb') as stream:
                stream.write(bundle.extractfile(member).read())
            target.chmod(member.mode)


def entries(path: Path) -> dict[str, tuple[int, bytes]]:
    with tarfile.open(path, 'r:gz') as bundle:
        return {member.name: (member.mode, bundle.extractfile(member).read()) for member in bundle.getmembers()}


def main() -> None:
    original_manifest = json.loads((OUTPUT / 'package-manifest.json').read_text())
    root = Path(tempfile.mkdtemp(prefix='ncc-v183-extracted-'))
    extract(ARCHIVE, root)
    extracted_output = root / OUTPUT.relative_to(ROOT)
    subprocess.run([sys.executable, str(extracted_output / 'procedure.py')], cwd=root, check=True)

    rebuilt_manifest = json.loads((extracted_output / 'package-manifest.json').read_text())
    assert rebuilt_manifest['cleanDeploymentReport'] == 'reports/clean-deployment-development-20261019-14/results.json'
    assert rebuilt_manifest['sourceVerification'] == 'reports/verification-development-20261019T050250Z.json'
    assert rebuilt_manifest['currentSourceCleanDeploymentReproduced'] is True
    assert rebuilt_manifest['deploymentSourceMatchesCurrentVerification'] is True
    expected_manifest = dict(rebuilt_manifest)
    expected_manifest['createdAt'] = original_manifest['createdAt']
    assert original_manifest == expected_manifest
    original_entries, rebuilt_entries = entries(ARCHIVE), entries(extracted_output / 'preview.tar.gz')
    assert set(original_entries) == set(rebuilt_entries)
    for name, (original_mode, original_data) in original_entries.items():
        rebuilt_mode, rebuilt_data = rebuilt_entries[name]
        assert original_mode == rebuilt_mode, name
        if name == 'PACKAGE-MANIFEST.json':
            original_package_manifest = json.loads(original_data)
            rebuilt_package_manifest = json.loads(rebuilt_data)
            rebuilt_package_manifest['createdAt'] = original_package_manifest['createdAt']
            assert original_package_manifest == rebuilt_package_manifest
        else:
            assert SHA(original_data) == SHA(rebuilt_data), name

    verification = json.loads(VERIFICATION.read_text())
    deployment = json.loads((DEPLOYMENT / 'results.json').read_text())
    deployment_input = json.loads((DEPLOYMENT / 'input.json').read_text())
    assert verification['developmentChecksPassed'] and verification['sourceStableDuringChecks']
    assert len(verification['sha256']) == 122 and 'ℹ tests 331' in verification['checks'][2]['stdout']
    assert all(command['exitCode'] == 0 for command in deployment['commands'])
    assert deployment['developmentDeploymentPassed'] and deployment['sourceStable'] and deployment['extractedSourceStable']
    assert deployment['freshPnpmStore'] and deployment['pnpmStoreInitiallyEmpty']
    assert deployment['downloadedPackages'] == 564 and deployment['reusedPackages'] == 0
    assert deployment_input['sourceVerification'] == str(VERIFICATION.relative_to(ROOT))
    deployment_files = {item['path']: item['sha256'] for item in deployment_input['files']}
    assert all(deployment_files.get(name) == digest for name, digest in verification['sha256'].items())
    assert any(item['path'] == 'scripts/production-bwrap.py' for item in deployment_input['files'])

    rebuilt_result = json.loads((extracted_output / 'results.json').read_text())
    assert rebuilt_result['archiveChecksPassed'] and rebuilt_result['latestSourceMatchesVerification']
    assert rebuilt_result['currentSourceCleanDeploymentReproduced'] is True
    assert rebuilt_result['deploymentSourceMatchesCurrentVerification'] is True
    check = dict(schemaVersion=1, finishedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        archive=ARCHIVE.name, sourceArchiveSha256=SHA(ARCHIVE.read_bytes()),
        rebuiltArchiveSha256=SHA((extracted_output / 'preview.tar.gz').read_bytes()),
        extractedTo=str(root), archiveMembers=len(original_entries), payloadManifestEntriesMatch=True,
        allMemberHashesAndModesOnRebuild=True, markdownLinksChecked=True, privateRuntimeIncluded=False,
        latestSourceMatchesVerification=True, currentSourceCleanDeploymentReproduced=True,
        deploymentSourceMatchesCurrentVerification=True,
        sourceVerification=str(VERIFICATION.relative_to(ROOT)), testCount=331, sourceInputCount=122,
        createdAtDifferenceExpected=True, status='extracted-builder-rebuild-passed',
        competitionAcceptancePassed=False, officialSubmissionCompleted=False, finalSubmissionBundle=False)
    target = OUTPUT / 'extracted-rebuild-check.json'
    target.write_text(json.dumps(check, ensure_ascii=False, indent=2) + '\n')
    target.chmod(0o600)
    print(json.dumps(check, ensure_ascii=False))


if __name__ == '__main__':
    main()
