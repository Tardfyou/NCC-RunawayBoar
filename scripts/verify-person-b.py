"""Run the B development gates and bind their artifacts to one source snapshot."""
import datetime
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]


def main():
    spec = importlib.util.spec_from_file_location('development_snapshot', ROOT / 'scripts/verify-development.py')
    snapshot_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(snapshot_module)
    started = datetime.datetime.now(datetime.timezone.utc)
    stamp = started.strftime('%Y%m%dT%H%M%SZ')
    output = ROOT / 'reports' / ('person-b-complete-development-' + stamp)
    output.mkdir(mode=0o700)
    before = snapshot_module.snapshot()
    tests = sorted(str(path.relative_to(ROOT)) for path in (ROOT / 'tests').glob('*.test.ts'))
    commands = [
        ('typecheck', ['pnpm', 'run', 'typecheck']),
        ('native-helper', ['pnpm', 'run', 'pretest']),
        ('typescript-tests', ['pnpm', 'exec', 'tsx', '--test', '--test-reporter=tap', '--test-concurrency=4', *tests]),
        ('archive-tests', ['python3', '-B', '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_submission_archive.py']),
        ('build', ['pnpm', 'run', 'build']),
        ('imports', ['node', '--input-type=module', '-e', 'for (const path of ["./dist/src/core/index.js", "./dist/src/runtime/host.js", "./dist/src/runtime/session.js", "./dist/src/ingress/memory.js", "./dist/src/ingress/document.js", "./dist/src/ingress/context.js", "./dist/src/eval/ingress.js"]) await import(path)']),
        ('cli-help', ['pnpm', 'start', '--help']),
        ('ingress-cli', ['pnpm', 'run', 'eval:ingress', '--', '--output', str(output / 'ingress'), '--retain-artifacts']),
    ]
    checks = []
    for name, argv in commands:
        tick = time.monotonic()
        try:
            result = subprocess.run(argv, cwd=ROOT, capture_output=True, text=True, timeout=600, check=False)
            stdout, stderr, code = result.stdout, result.stderr, result.returncode
        except subprocess.TimeoutExpired as error:
            stdout = (error.stdout or b'').decode(errors='replace') if isinstance(error.stdout, bytes) else error.stdout or ''
            stderr = 'Development check timed out after 600 seconds.'
            code = 124
        log = output / (name + '.log')
        log.write_text(stdout + stderr)
        log.chmod(0o600)
        check = dict(name=name, argv=argv, exitCode=code, elapsedSeconds=round(time.monotonic() - tick, 3),
                     log=str(log.relative_to(ROOT)), logSha256=hashlib.sha256(log.read_bytes()).hexdigest())
        checks.append(check)
        print(json.dumps(check, ensure_ascii=False), flush=True)
        if code:
            break
    after = snapshot_module.snapshot()
    record = dict(schemaVersion=1, scope='person-b-development-packages', startedAt=started.isoformat(),
                  finishedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  baseCommit=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(), workingTreeChangesIncluded=True,
                  node=subprocess.check_output(['node', '--version'], text=True).strip(), pnpm=subprocess.check_output(['pnpm', '--version'], text=True).strip(),
                  sourceStableDuringChecks=before == after, sourceSha256=after, checks=checks,
                  checksPassed=len(checks) == len(commands) and all(check['exitCode'] == 0 for check in checks) and before == after,
                  competitionAcceptancePassed=False, liveModelRequests=0, humanApprovalRuns=0,
                  semanticEpisodeDirectory=os.environ.get('NCC_SEMANTIC_EPISODE_DIRECTORY'),
                  memoryEpisodeDirectory=os.environ.get('NCC_MEMORY_EPISODE_DIRECTORY'))
    path = ROOT / 'reports' / ('verification-person-b-complete-development-' + stamp + '.json')
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(dict(record=str(path.relative_to(ROOT)), checksPassed=record['checksPassed']), ensure_ascii=False), flush=True)
    return 0 if record['checksPassed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
