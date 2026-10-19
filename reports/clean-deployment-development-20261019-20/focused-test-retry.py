#!/usr/bin/env python3
"""Record an isolated retry of the one full-suite timeout from deployment 20."""
import datetime
import json
from pathlib import Path
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
SOURCE = Path('/tmp/ncc-clean-deployment-development-20261019-20-serial/source')
TEST = 'tests/impacts.test.ts'
PATTERN = 'independent backup/restore CLI validates'


def main():
    started = time.monotonic()
    result = subprocess.run([
        'pnpm', 'exec', 'tsx', '--test', f'--test-name-pattern={PATTERN}', TEST,
    ], cwd=SOURCE, capture_output=True, text=True)
    elapsed = round(time.monotonic() - started, 3)
    output = result.stdout + result.stderr
    test_match = re.search(r'ℹ tests (\d+)', output)
    pass_match = re.search(r'ℹ pass (\d+)', output)
    fail_match = re.search(r'ℹ fail (\d+)', output)
    cancelled_match = re.search(r'ℹ cancelled (\d+)', output)
    passed = result.returncode == 0 and test_match and test_match[1] == '1' and pass_match and pass_match[1] == '1' and fail_match and fail_match[1] == '0' and cancelled_match and cancelled_match[1] == '0'
    record = {
        'schemaVersion': 1,
        'sourceCommit': subprocess.run(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip(),
        'sourceVerification': 'reports/verification-development-20261019T132613Z.json',
        'sourceDirectory': str(SOURCE),
        'argv': ['pnpm', 'exec', 'tsx', '--test', f'--test-name-pattern={PATTERN}', TEST],
        'elapsedSeconds': elapsed,
        'exitCode': result.returncode,
        'testSummary': {
            'total': int(test_match[1]) if test_match else 0,
            'passed': int(pass_match[1]) if pass_match else 0,
            'failed': int(fail_match[1]) if fail_match else -1,
            'cancelled': int(cancelled_match[1]) if cancelled_match else -1,
        },
        'focusedRetryPassed': bool(passed),
        'stdout': result.stdout,
        'stderr': result.stderr,
        'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
    }
    path = OUTPUT / 'focused-test-retry.json'
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    path.chmod(0o600)
    print(json.dumps({
        'elapsedSeconds': elapsed,
        'testSummary': record['testSummary'],
        'focusedRetryPassed': bool(passed),
    }, sort_keys=True))
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
