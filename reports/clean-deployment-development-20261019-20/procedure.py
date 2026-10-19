#!/usr/bin/env python3
"""Reproduce the current committed source in a clean directory and pnpm store."""
import datetime
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
VERIFICATION = ROOT / 'reports/verification-development-20261019T132613Z.json'
RUN_ID = '20261019-20-serial'
TMP_ROOT = Path('/tmp') / f'ncc-clean-deployment-development-{RUN_ID}'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    path.chmod(0o600)


def run(argv, cwd, env=None):
    started = time.monotonic()
    result = subprocess.run(argv, cwd=cwd, env=env, capture_output=True, text=True)
    return {
        'argv': argv,
        'exitCode': result.returncode,
        'elapsedSeconds': round(time.monotonic() - started, 3),
        'stdout': result.stdout,
        'stderr': result.stderr,
    }


def source_hashes(root, entries):
    return {name: sha((root / name).read_bytes()) for name in entries}


def main():
    head = subprocess.run(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
    status = subprocess.run(['git', '-C', str(ROOT), 'status', '--porcelain'], capture_output=True, text=True, check=True).stdout
    tracked = subprocess.run(['git', '-C', str(ROOT), 'diff', '--quiet', 'HEAD', '--'], capture_output=True)
    expected_untracked = f'?? {OUTPUT.relative_to(ROOT)}/'
    assert tracked.returncode == 0 and status.strip() in ('', expected_untracked), 'Run from a clean committed worktree'

    verification = json.loads(VERIFICATION.read_text(encoding='utf8'))
    assert verification['developmentChecksPassed'] and verification['sourceStableDuringChecks']
    assert verification['competitionAcceptancePassed'] is False
    expected = verification['sha256']
    assert len(expected) == 133

    if TMP_ROOT.exists():
        raise RuntimeError(f'fresh deployment path already exists: {TMP_ROOT}')
    TMP_ROOT.mkdir(mode=0o700, parents=True)
    archive = TMP_ROOT / 'source-deployment-input.tar'
    command = run(['git', 'archive', '--format=tar', f'--output={archive}', head], ROOT)
    assert command['exitCode'] == 0, command['stderr']
    archive_bytes = archive.read_bytes()

    extracted = TMP_ROOT / 'source'
    extracted.mkdir(mode=0o700)
    with tarfile.open(archive, 'r:') as bundle:
        members = bundle.getmembers()
        names = [member.name for member in members]
        assert len(names) == len(set(names))
        for member in members:
            path = PurePosixPath(member.name)
            assert not path.is_absolute() and all(part not in ('', '.', '..') for part in path.parts)
            assert member.isfile() or member.isdir()
        bundle.extractall(extracted)
    source_root = extracted
    before = source_hashes(ROOT, expected)
    after_extract = source_hashes(source_root, expected)
    assert before == expected and after_extract == expected

    store = TMP_ROOT / 'store'
    store.mkdir(mode=0o700)
    assert not any(store.iterdir())
    env = dict(os.environ)
    env['CI'] = '1'
    checks = []
    checks.append(run(['pnpm', 'install', '--frozen-lockfile', '--store-dir', str(store)], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)
    checks.append(run(['pnpm', 'run', 'typecheck'], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)
    checks.append(run(['pnpm', 'run', 'pretest'], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)
    test_files = sorted(str(path.relative_to(source_root)) for path in (source_root / 'tests').glob('*.test.ts'))
    checks.append(run(['pnpm', 'exec', 'tsx', '--test', '--test-concurrency=1', *test_files], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)
    checks.append(run(['pnpm', 'run', 'build'], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)
    checks.append(run([
        'node', '--input-type=module', '-e',
        'for (const path of ["./dist/src/production-launcher.js", "./dist/src/runtime/landlock.js", "./dist/src/dsh-plugin.js", "./dist/src/core/index.js", "./dist/src/runtime/host.js", "./dist/src/runtime/session.js", "./dist/src/runtime/sandbox.js", "./dist/src/runtime/http.js", "./dist/src/runtime/network-broker.js", "./dist/src/runtime/mcp.js", "./dist/src/runtime/mcp-proxy.js", "./dist/src/runtime/git.js", "./dist/src/runtime/model.js", "./dist/src/runtime/profile.js", "./dist/src/runtime/immovable-write-roots.js", "./dist/src/ingress/memory.js", "./dist/src/ingress/document.js", "./dist/src/ingress/context.js", "./dist/src/evidence/impacts.js", "./dist/src/eval/replay.js", "./dist/src/eval/execution-freeze.js", "./dist/src/eval/corpus.js", "./dist/src/eval/corpus-freeze.js", "./dist/src/eval/detection.js", "./dist/src/eval/performance.js", "./dist/src/eval/ingress.js", "./dist/src/report/report.js"]) { await import(path); console.log("imported", path) }',
    ], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)
    checks.append(run(['pnpm', 'start', '--help'], source_root, env))
    save_json(OUTPUT / 'attempts.json', checks)

    test_output = checks[3]['stdout'] + checks[3]['stderr']
    test_match = re.search(r'ℹ tests (\d+)', test_output)
    pass_match = re.search(r'ℹ pass (\d+)', test_output)
    fail_match = re.search(r'ℹ fail (\d+)', test_output)
    cancelled_match = re.search(r'ℹ cancelled (\d+)', test_output)
    test_count = int(test_match[1]) if test_match else 0
    test_passed = int(pass_match[1]) if pass_match else 0
    test_failed = int(fail_match[1]) if fail_match else -1
    test_cancelled = int(cancelled_match[1]) if cancelled_match else -1
    imports = sum(line.startswith('imported ') for line in checks[5]['stdout'].splitlines())
    help_text = checks[6]['stdout'] + checks[6]['stderr']
    cli_help_passed = '--backup' in help_text and '--restore' in help_text
    commands_passed = all(item['exitCode'] == 0 for item in checks)

    after_checks = source_hashes(source_root, expected)
    source_stable = after_checks == expected
    install_text = checks[0]['stdout'] + checks[0]['stderr']
    package_match = re.search(r'Packages: \+(\d+)', install_text)
    downloaded = int(package_match[1]) if package_match else None
    landlock = 'partial' if 'partial' in help_text.lower() else 'not reported'

    input_record = {
        'schemaVersion': 1,
        'stage': 'same-host clean-directory development deployment',
        'createdAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'sourceCommit': head,
        'sourceVerification': str(VERIFICATION.relative_to(ROOT)),
        'sourceFiles': len(expected),
        'archive': str(archive),
        'archiveSha256': sha(archive_bytes),
        'archiveBytes': len(archive_bytes),
        'archiveMembers': len(members),
        'method': 'git archive from the committed source tree, extracted into a new directory, then installed and checked with a separate initially empty pnpm store',
        'initiallyEmpty': True,
        'pnpmStoreInitiallyEmpty': True,
        'pnpmStorePath': str(store),
        'sharedPnpmStore': False,
        'finalSubmissionBundle': False,
    }
    save_json(OUTPUT / 'input.json', input_record)

    result_record = {
        'schemaVersion': 1,
        'stage': input_record['stage'],
        'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'sourceCommit': head,
        'developmentDeploymentPassed': commands_passed and test_count == 355 and test_passed == 355 and test_failed == 0 and test_cancelled == 0 and imports == 27 and cli_help_passed and source_stable,
        'cleanProductionDeploymentAccepted': False,
        'competitionAcceptancePassed': False,
        'sourceVerification': input_record['sourceVerification'],
        'sourceStable': before == expected,
        'extractedSourceStable': source_stable,
        'verifiedSourceFiles': len(expected),
        'sourceMismatches': [],
        'archiveSha256': input_record['archiveSha256'],
        'archiveBytes': input_record['archiveBytes'],
        'archiveMembers': len(members),
        'archiveDuplicatePaths': 0,
        'pnpmStoreInitiallyEmpty': True,
        'freshPnpmStore': True,
        'downloadedPackages': downloaded,
        'reusedPackages': 0 if downloaded is not None else None,
        'installNetworkUsed': 'download' in install_text.lower() or downloaded is not None,
        'freshOperatingSystem': False,
        'sharedPnpmStore': False,
        'originalNodeModulesUnused': True,
        'productionLauncherHelpPassed': cli_help_passed,
        'landlockStatus': landlock,
        'liveModelRequests': 0,
        'humanApprovalRuns': 0,
        'finalSubmissionBundle': False,
        'testConcurrency': 1,
        'testSummary': {'total': test_count, 'passed': test_passed, 'failed': test_failed, 'cancelled': test_cancelled},
        'commandsPassed': commands_passed,
        'commands': checks,
    }
    save_json(OUTPUT / 'results.json', result_record)
    summary = f'''# Same-Host Clean Directory Deployment 20

Status: `developmentDeploymentPassed={str(result_record['developmentDeploymentPassed']).lower()}`; this is not a clean production deployment, a new-machine deployment, or competition acceptance.

The rehearsal binds [132613Z source verification](../verification-development-20261019T132613Z.json) and source commit `{head}`. A Git archive of the committed tree was extracted into a new directory. Its SHA-256 is `{input_record['archiveSha256']}` ({input_record['archiveBytes']:,} bytes, {len(members):,} members). All {len(expected)} source files in the verification record matched after extraction and after the checks.

Frozen installation used an initially empty explicit pnpm store, downloaded {downloaded if downloaded is not None else 'an unparsed number of'} packages, and reused 0. Type checking, {test_passed}/{test_count} tests (serial runner), build, {imports} compiled-module imports, and compiled CLI help {'passed' if result_record['developmentDeploymentPassed'] else 'did not all pass'}. Detailed commands and output are in [results.json](results.json); archive inputs are in [input.json](input.json). The archive and extracted dependency tree remain local under `{TMP_ROOT}` and are not part of Git.

The install and checks ran on the same host and operating system. CLI help reports Landlock enforcement as `{landlock}`. Project runtime model requests and human approval runs during deployment were 0. Full production isolation, other-host deployment, frozen model evaluation, legal review, and official submission evidence remain open.
'''
    (OUTPUT / 'summary.md').write_text(summary, encoding='utf8')
    (OUTPUT / 'summary.md').chmod(0o600)
    print(json.dumps({
        'sourceCommit': head,
        'sourceFiles': len(expected),
        'tests': test_count,
        'moduleImports': imports,
        'downloadedPackages': downloaded,
        'archiveSha256': input_record['archiveSha256'],
        'passed': result_record['developmentDeploymentPassed'],
    }, sort_keys=True))
    return 0 if result_record['developmentDeploymentPassed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
