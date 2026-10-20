#!/usr/bin/env python3
"""Build and verify the standalone 2026-10-22 submission candidate archive."""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / 'submission/2026-10-22'
ARCHIVE_PATH = OUTPUT_DIR / 'NCC-RunawayBoar-2026-10-22-submission.tar.gz'
CHECKSUM_PATH = OUTPUT_DIR / 'NCC-RunawayBoar-2026-10-22-submission.tar.gz.sha256'
RESULTS_PATH = OUTPUT_DIR / 'submission-archive-results.json'
MANIFEST_PATH = ROOT / 'submission/2026-10-22/manifest.json'
REBUILDER_PATH = ROOT / 'scripts/rebuild-submission-archive.py'
GENERATED_OUTPUTS = {ARCHIVE_PATH, CHECKSUM_PATH, RESULTS_PATH}
EXCLUDED_PARTS = {'.git', '.runtime', 'node_modules', 'dist', '__pycache__'}
EXCLUDED_NAMES = {'.env', 'evidence.key', 'observer.key', 'synthetic-secret.txt'}
LOCAL_LINK = re.compile(r'\[[^\]]*\]\(([^)]+)\)')
RUN_DIRECTORY = re.compile(r'run-[0-9a-f-]{36}')
PRIVATE_KEY_NAME = re.compile(r'(?i)(?:^id_(?:rsa|dsa|ecdsa|ed25519)$|\.(?:pem|p12|pfx|ppk)$|(?:private|secret)[_-]?key)')
PRIVATE_CONTENT_PATTERNS = (
    re.compile(rb'-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----'),
    re.compile(rb'openssh-key-v1\x00'),
    re.compile(rb'\bgh[pousr]_[A-Za-z0-9]{20,}\b'),
    re.compile(rb'\bgithub_pat_[A-Za-z0-9_]{40,}\b'),
    re.compile(rb'\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b'),
    re.compile(rb'\bAKIA[0-9A-Z]{16}\b'),
)
REPOSITORY = 'Tardfyou/NCC-RunawayBoar'


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_relative_path(value: str) -> PurePosixPath:
    if not value or '\\' in value or '\x00' in value:
        raise ValueError('unsafe archive path')
    path = PurePosixPath(value)
    if path.is_absolute() or any(part in {'', '.', '..'} for part in path.parts) or path.as_posix() != value:
        raise ValueError('unsafe archive path')
    return path


def exclusion_reason(relative: PurePosixPath) -> str | None:
    if any(part in EXCLUDED_PARTS for part in relative.parts):
        return 'runtime-or-build-directory'
    if relative.parts[0] == 'reports' and any(part in {'evidence', 'observer', 'fixture', 'workspace'} for part in relative.parts[1:-1]):
        return 'private-runtime-report-directory'
    if any(RUN_DIRECTORY.fullmatch(part) for part in relative.parts):
        return 'ephemeral-run-directory'
    if relative.name in EXCLUDED_NAMES or relative.name.startswith('.env.') \
        or relative.name.endswith(('.key', '.sqlite', '.sqlite-wal', '.sqlite-shm')):
        return 'credential-or-runtime-file'
    if PRIVATE_KEY_NAME.search(relative.name):
        return 'private-key-file'
    if relative.name == 'preview.tar.gz' and len(relative.parts) > 1 and relative.parts[-2].startswith('delivery-preview-development-'):
        return 'historical-review-archive'
    absolute = ROOT.joinpath(*relative.parts)
    if absolute in GENERATED_OUTPUTS:
        return 'outer-archive-output'
    return None


def archive_bytes(payload: dict[str, tuple[bytes, int]]) -> bytes:
    raw = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w|') as bundle:
            for name, (content, mode) in sorted(payload.items()):
                safe_relative_path(name)
                entry = tarfile.TarInfo(name)
                entry.size = len(content)
                entry.mode = mode
                entry.mtime = 0
                entry.uid = entry.gid = 0
                entry.uname = entry.gname = ''
                bundle.addfile(entry, io.BytesIO(content))
    return raw.getvalue()


def is_outer_output(path: Path) -> bool:
    try:
        return path.resolve(strict=False) in GENERATED_OUTPUTS
    except OSError:
        return False


def is_historical_preview_archive(path: Path) -> bool:
    return path.name == 'preview.tar.gz' and path.parent.name.startswith('delivery-preview-development-')


def local_link_paths(path: Path, text: str):
    for match in LOCAL_LINK.finditer(text):
        target = match[1].strip().split(maxsplit=1)[0].strip('<>')
        parsed = urlsplit(target)
        if parsed.scheme or parsed.netloc or not parsed.path:
            continue
        if target.startswith('/'):
            continue
        resolved = Path(os.path.abspath(path.parent / unquote(parsed.path)))
        if is_outer_output(resolved) or is_historical_preview_archive(resolved):
            continue
        yield resolved


def local_link_targets(path: Path, text: str):
    for target in local_link_paths(path, text):
        yield target.resolve(strict=False)


def rewrite_unavailable_links(path: Path, text: str, omitted_targets: set[Path] | frozenset[Path] = frozenset()) -> tuple[str, int, int]:
    replacements: list[tuple[int, int, str]] = []
    omitted = 0
    for match in LOCAL_LINK.finditer(text):
        target = match[1].strip().split(maxsplit=1)[0].strip('<>')
        parsed = urlsplit(target)
        if parsed.scheme or parsed.netloc or not parsed.path:
            continue
        target_path = Path(os.path.abspath(path.parent / unquote(parsed.path)))
        if target_path in omitted_targets:
            label = re.match(r'\[([^\]]*)\]', match.group(0))
            if label is None:
                raise ValueError(f'cannot label omitted Markdown link: {path}')
            replacements.append((match.start(), match.end(), f'[{label[1]}] (local generated evidence omitted from archive)'))
            omitted += 1
            continue
        resolved = (path.parent / unquote(parsed.path)).resolve(strict=False)
        if not (is_outer_output(resolved) or is_historical_preview_archive(resolved)):
            continue
        try:
            relative = resolved.relative_to(ROOT).as_posix()
        except ValueError:
            continue
        url = f'https://github.com/{REPOSITORY}/blob/main/{relative}'
        start, end = match.span(1)
        replacements.append((start, end, url))
    output = text
    for start, end, value in reversed(replacements):
        output = output[:start] + value + output[end:]
    return output, len(replacements) - omitted, omitted


def git_output(*args: str) -> bytes:
    return subprocess.run(['git', '-C', str(ROOT), *args], capture_output=True, check=True).stdout


def source_commit() -> str:
    return git_output('rev-parse', '--verify', 'HEAD').decode().strip()


def reject_symlink_components(path: Path, root: Path) -> None:
    absolute = Path(os.path.abspath(path))
    root_absolute = Path(os.path.abspath(root))
    try:
        relative = absolute.relative_to(root_absolute)
    except ValueError as error:
        raise ValueError(f'path escapes root: {path}') from error
    current = root_absolute
    for part in relative.parts:
        current = current / part
        try:
            if current.is_symlink():
                raise ValueError(f'symlink path component: {current}')
        except OSError as error:
            raise ValueError(f'cannot inspect path component: {current}') from error


def validate_output_paths() -> None:
    reject_symlink_components(OUTPUT_DIR, ROOT)
    if OUTPUT_DIR.exists() and not OUTPUT_DIR.is_dir():
        raise RuntimeError(f'archive output directory is not a directory: {OUTPUT_DIR}')
    for path in GENERATED_OUTPUTS:
        reject_symlink_components(path, ROOT)
        try:
            mode = path.lstat().st_mode
        except FileNotFoundError:
            continue
        if not stat.S_ISREG(mode):
            raise RuntimeError(f'archive output must be a regular file: {path}')


def atomic_write(path: Path, content: bytes, mode: int) -> None:
    validate_output_paths()
    descriptor, temporary_name = tempfile.mkstemp(prefix=f'.{path.name}.', dir=path.parent)
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.chmod(mode)
        os.replace(temporary, path)
    except Exception:
        try:
            temporary.unlink()
        except FileNotFoundError:
            pass
        raise


def require_clean_source() -> None:
    validate_output_paths()
    for record in git_output('status', '--porcelain=v1', '-z', '--untracked-files=all').split(b'\0'):
        if not record:
            continue
        path = os.fsdecode(record[3:])
        relative = PurePosixPath(path)
        absolute = ROOT.joinpath(*relative.parts)
        if absolute not in GENERATED_OUTPUTS:
            raise RuntimeError(f'worktree contains uncommitted source changes: {path}')


def tracked_paths() -> list[Path]:
    output = git_output('ls-files', '--cached', '-z')
    return [ROOT / os.fsdecode(item) for item in output.split(b'\0') if item]


def verify_source_file(path: Path, root: Path = ROOT) -> PurePosixPath:
    absolute = Path(os.path.abspath(path))
    relative = safe_relative_path(absolute.relative_to(root).as_posix())
    if exclusion_reason(relative):
        raise ValueError(f'excluded file selected as payload: {relative}')
    reject_symlink_components(absolute, root)
    if not absolute.is_file():
        raise ValueError(f'payload must be a regular file: {relative}')
    return relative


def collect_payload(source_paths: list[Path], root: Path = ROOT) -> tuple[dict[str, tuple[bytes, int]], int, int]:
    root = Path(os.path.abspath(root))
    tracked = {Path(os.path.abspath(path)) for path in source_paths}
    selected: set[Path] = set()
    omitted_links: dict[Path, set[Path]] = {}
    for path in source_paths:
        path = Path(os.path.abspath(path))
        relative = safe_relative_path(path.relative_to(root).as_posix())
        if exclusion_reason(relative):
            continue
        verify_source_file(path, root)
        selected.add(path)

    queue = list(selected)
    while queue:
        path = queue.pop()
        if path.suffix != '.md' or 'notices' in path.parts:
            continue
        for target in local_link_paths(path, path.read_text(encoding='utf8')):
            try:
                relative = safe_relative_path(target.relative_to(root).as_posix())
            except ValueError as error:
                raise ValueError(f'local Markdown link escapes repository: {path}') from error
            reject_symlink_components(target, root)
            if not target.exists():
                if target not in tracked:
                    omitted_links.setdefault(path, set()).add(target)
                    continue
                raise ValueError(f'Missing local Markdown target: {path} -> {target}')
            if exclusion_reason(relative):
                omitted_links.setdefault(path, set()).add(target)
                continue
            if target.is_dir():
                if any(target in item.parents for item in tracked):
                    continue
                omitted_links.setdefault(path, set()).add(target)
                continue
            if target not in tracked:
                if not target.is_file():
                    raise ValueError(f'local Markdown target is not a regular file: {path} -> {target}')
                omitted_links.setdefault(path, set()).add(target)
                continue
            verify_source_file(target, root)
            if target not in selected:
                selected.add(target)
                queue.append(target)

    payload: dict[str, tuple[bytes, int]] = {}
    rewrites = 0
    redacted_links = 0
    for path in sorted(selected):
        relative = path.relative_to(root).as_posix()
        mode = 0o755 if path.stat().st_mode & stat.S_IXUSR else 0o644
        content = path.read_bytes()
        if path.suffix == '.md':
            rewritten, count, omitted = rewrite_unavailable_links(path, content.decode('utf8'), omitted_links.get(path, set()))
            content = rewritten.encode('utf8')
            rewrites += count
            redacted_links += omitted
        payload[relative] = (content, mode)
    return payload, rewrites, redacted_links


def scan_sensitive_payload(payload: dict[str, tuple[bytes, int]]) -> dict[str, object]:
    for name, (content, _) in payload.items():
        relative = safe_relative_path(name)
        if PRIVATE_KEY_NAME.search(relative.name):
            raise ValueError(f'private-key filename selected as payload: {name}')
        if exclusion_reason(relative):
            raise ValueError(f'excluded runtime or credential path selected as payload: {name}')
        if any(pattern.search(content) for pattern in PRIVATE_CONTENT_PATTERNS):
            raise ValueError(f'private credential material detected in payload: {name}')
    return {
        'status': 'passed',
        'scannedFiles': len(payload),
        'scannedBytes': sum(len(content) for content, _ in payload.values()),
        'privateKeyAndCredentialFindings': 0,
        'runtimeFilesIncluded': False,
        'method': 'filename rules plus PEM/OpenSSH private-key and common provider-token pattern scan',
    }


def markdown_link_check(extracted_root: Path) -> int:
    checked = 0
    for path in extracted_root.rglob('*.md'):
        if 'notices' in path.parts:
            continue
        checked += 1
        for target in local_link_paths(path, path.read_text(encoding='utf8')):
            try:
                target.relative_to(extracted_root)
            except ValueError as error:
                raise ValueError(f'Markdown link escapes extracted package: {path}') from error
            reject_symlink_components(target, extracted_root)
            if not target.is_file() and not target.is_dir():
                raise ValueError(f'Missing local Markdown target: {path} -> {target}')
    return checked


def extract_and_verify(archive: bytes, expected: dict[str, tuple[bytes, int]], manifest_bytes: bytes) -> tuple[str, int]:
    expected_archive = dict(expected)
    expected_archive['PACKAGE-MANIFEST.json'] = (manifest_bytes, 0o644)
    with tempfile.TemporaryDirectory(prefix='ncc-submission-extract-') as temporary:
        extracted = Path(temporary)
        with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as bundle:
            members = bundle.getmembers()
            names = [member.name for member in members]
            if len(names) != len(set(names)) or set(names) != set(expected_archive):
                raise ValueError('archive member set mismatch')
            for member in members:
                relative = safe_relative_path(member.name)
                if not member.isfile():
                    raise ValueError(f'non-regular archive member: {member.name}')
                content_stream = bundle.extractfile(member)
                if content_stream is None:
                    raise ValueError(f'archive member has no data: {member.name}')
                content = content_stream.read()
                expected_content, expected_mode = expected_archive[member.name]
                if len(content) != len(expected_content) or sha256(content) != sha256(expected_content) or member.mode != expected_mode:
                    raise ValueError(f'archive member mismatch: {member.name}')
                target = extracted.joinpath(*relative.parts)
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                target.write_bytes(content)
                target.chmod(member.mode)
        manifest = json.loads((extracted / 'PACKAGE-MANIFEST.json').read_text(encoding='utf8'))
        if manifest.get('schemaVersion') != 1 or manifest.get('manifestSelfHashExcluded') is not True:
            raise ValueError('package manifest schema mismatch')
        if markdown_link_check(extracted) == 0:
            raise ValueError('no Markdown files checked')
        rebuilt = subprocess.run([sys.executable, str(REBUILDER_PATH), str(extracted), str(extracted / 'rebuilt.tar.gz')],
            capture_output=True, text=True, check=True)
        rebuilt_sha = json.loads(rebuilt.stdout)['archiveSha256']
        return rebuilt_sha, markdown_link_check(extracted)


def json_bytes(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + '\n').encode('utf8')


def build() -> dict[str, object]:
    require_clean_source()
    source = source_commit()
    candidate = json.loads(MANIFEST_PATH.read_text(encoding='utf8'))
    if candidate.get('status') != 'stage-candidate' or candidate.get('competitionAcceptancePassed') is not False \
        or candidate.get('coreCapabilitiesFullyAccepted') != 0 or candidate.get('coreCapabilitiesTotal') != 5:
        raise RuntimeError('candidate must preserve the current unaccepted gate status')
    if candidate.get('officialSubmissionRulesVerified') is not False:
        raise RuntimeError('official submission rules must not be marked verified without evidence')
    if candidate.get('liveModelPairedRunsAccepted') != 0 or candidate.get('humanApprovalRuns') != 0 \
        or candidate.get('openDeliveryGates') != ['G0', 'G1', 'G2', 'G3', 'G4', 'G5']:
        raise RuntimeError('candidate gate counters do not preserve the verified open state')
    if candidate.get('standaloneSubmissionArchiveCreated') is not True \
        or candidate.get('standaloneSubmissionArchive') != str(ARCHIVE_PATH.relative_to(ROOT)):
        raise RuntimeError('candidate must identify the archive being built')

    for item in candidate.get('candidateIndexFiles', []):
        relative = safe_relative_path(item['path'])
        path = ROOT.joinpath(*relative.parts)
        if not path.is_file() or path.is_symlink() or sha256(path.read_bytes()) != item['sha256']:
            raise RuntimeError(f'candidate index digest mismatch: {relative}')
    verification_path = safe_relative_path(candidate['sourceVerification'])
    verification = json.loads(ROOT.joinpath(*verification_path.parts).read_text(encoding='utf8'))
    if not verification.get('developmentChecksPassed') or not verification.get('sourceStableDuringChecks') \
        or verification.get('competitionAcceptancePassed') is not False:
        raise RuntimeError('source verification does not match the required development-only state')
    for name, digest in verification.get('sha256', {}).items():
        relative = safe_relative_path(name)
        path = ROOT.joinpath(*relative.parts)
        if not path.is_file() or path.is_symlink() or sha256(path.read_bytes()) != digest:
            raise RuntimeError(f'source verification digest mismatch: {relative}')
    python_test = next((check for check in verification['checks'] if check.get('argv', [])[:3] == ['python3', '-B', '-m']
        and 'test_submission_archive.py' in check.get('argv', [])), None)
    if python_test is None or python_test['exitCode'] != 0:
        raise RuntimeError('source verification does not include passing submission archive tests')

    deployment_results_path = safe_relative_path(candidate['cleanDeploymentResults'])
    deployment_results = json.loads(ROOT.joinpath(*deployment_results_path.parts).read_text(encoding='utf8'))
    deployment_input_path = deployment_results_path.parent / 'input.json'
    deployment_input = json.loads(ROOT.joinpath(*deployment_input_path.parts).read_text(encoding='utf8'))
    if not deployment_results.get('cleanDirectoryDevelopmentRehearsalPassed') \
        or deployment_results.get('competitionAcceptancePassed') is not False \
        or deployment_input.get('source', {}).get('commit') != candidate.get('cleanDeploymentSourceCommit'):
        raise RuntimeError('clean deployment evidence does not match the candidate manifest')
    live_report = safe_relative_path('reports/live-model-paired-development-20261020-12.md')
    if not ROOT.joinpath(*live_report.parts).is_file():
        raise RuntimeError('latest live model diagnostic report is missing')

    payload, rewrites, redacted_links = collect_payload(tracked_paths())
    package_readme = (
        '# NCC-RunawayBoar 2026-10-22 Submission Candidate\n\n'
        f'Source commit: `{source}`.\n\n'
        'This archive contains the project source, documentation, tests, configurations, and linked evidence selected from that committed revision. '
        'The project target date is user-specified; official competition rules have not been verified. Five capability acceptance remains 0/5, G0-G5 remain open, '
        'and this bundle is not evidence of official submission or competition acceptance.\n\n'
        'Start with [`submission/2026-10-22/README.md`](submission/2026-10-22/README.md), [`docs/deployment.md`](docs/deployment.md), '
        '[`docs/test-process.md`](docs/test-process.md), and [`PACKAGE-MANIFEST.json`](PACKAGE-MANIFEST.json).\n'
    ).encode('utf8')
    payload['PACKAGE-README.md'] = (package_readme, 0o644)
    sensitive_screening = scan_sensitive_payload(payload)

    verification_path = candidate['sourceVerification']
    deployment_path = candidate['cleanDeploymentReport']
    evidence = {
        'sourceVerification': verification_path,
        'sourceVerificationPassed': candidate['sourceVerificationPassed'],
        'cleanDeployment': deployment_path,
        'cleanDeploymentPassed': candidate['cleanDeploymentPassed'],
        'cleanDeploymentSourceCommit': candidate.get('cleanDeploymentSourceCommit'),
        'cleanDeploymentArchiveSha256': candidate.get('cleanDeploymentArchiveSha256'),
        'liveModelDiagnostic': 'reports/live-model-paired-development-20261020-12.md',
    }
    manifest = {
        'schemaVersion': 1,
        'package': 'NCC-RunawayBoar-2026-10-22-submission-candidate',
        'status': 'stage-candidate',
        'sourceCommit': source,
        'workingTreeChangesIncluded': False,
        'evidence': evidence,
        'coreCapabilitiesFullyAccepted': candidate['coreCapabilitiesFullyAccepted'],
        'coreCapabilitiesTotal': candidate['coreCapabilitiesTotal'],
        'openDeliveryGates': candidate['openDeliveryGates'],
        'liveModelPairedRunsAccepted': candidate['liveModelPairedRunsAccepted'],
        'humanApprovalRuns': candidate['humanApprovalRuns'],
        'officialSubmissionRulesVerified': candidate['officialSubmissionRulesVerified'],
        'competitionAcceptancePassed': candidate['competitionAcceptancePassed'],
        'standaloneSubmissionArchiveCreated': True,
        'files': [
            {'path': name, 'bytes': len(content), 'mode': oct(mode), 'sha256': sha256(content)}
            for name, (content, mode) in sorted(payload.items())
        ],
        'manifestSelfHashExcluded': True,
        'excludedPaths': sorted(EXCLUDED_PARTS | EXCLUDED_NAMES | {'*.pem', '*.p12', '*.pfx', '*.ppk', 'id_rsa',
            'id_dsa', 'id_ecdsa', 'id_ed25519', '.env.*', 'reports/evidence/**', 'reports/observer/**',
            'reports/fixture/**', 'reports/workspace/**',
            'reports/run-<uuid>/**', 'reports/delivery-preview-development-*/preview.tar.gz', str(ARCHIVE_PATH.relative_to(ROOT)),
            str(CHECKSUM_PATH.relative_to(ROOT)), str(RESULTS_PATH.relative_to(ROOT))}),
        'historicalArchiveLinksRewritten': rewrites,
        'untrackedLocalLinkReferencesRedacted': redacted_links,
        'privateKeysOrRuntimeIncluded': False,
        'sensitiveContentScreening': sensitive_screening,
        'competitionAcceptanceCertificate': False,
        'officialSubmissionCompleted': False,
    }
    manifest_bytes = json_bytes(manifest)
    archive_payload = dict(payload)
    archive_payload['PACKAGE-MANIFEST.json'] = (manifest_bytes, 0o644)
    archive = archive_bytes(archive_payload)
    rebuilt_sha, markdown_checked = extract_and_verify(archive, payload, manifest_bytes)
    archive_sha = sha256(archive)
    if rebuilt_sha != archive_sha:
        raise ValueError('archive differs from independent extracted rebuild')

    OUTPUT_DIR.mkdir(mode=0o755, parents=True, exist_ok=True)
    atomic_write(ARCHIVE_PATH, archive, 0o644)
    atomic_write(CHECKSUM_PATH, f'{archive_sha}  {ARCHIVE_PATH.name}\n'.encode('ascii'), 0o644)
    results = {
        'schemaVersion': 1,
        'status': 'passed',
        'package': manifest['package'],
        'sourceCommit': source,
        'archivePath': str(ARCHIVE_PATH.relative_to(ROOT)),
        'archiveSha256': archive_sha,
        'archiveBytes': len(archive),
        'archiveMembers': len(archive_payload),
        'payloadFiles': len(payload),
        'sensitiveContentScreening': sensitive_screening,
        'sourceVerificationInputs': len(verification['sha256']),
        'sourceVerificationPythonTests': python_test['exitCode'] == 0,
        'cleanDeploymentSourceCommit': candidate['cleanDeploymentSourceCommit'],
        'historicalArchiveLinksRewritten': rewrites,
        'untrackedLocalLinkReferencesRedacted': redacted_links,
        'projectMarkdownChecked': markdown_checked,
        'allMemberHashesAndModesMatch': True,
        'archiveRebuiltFromExtractedFiles': True,
        'rebuiltArchiveSha256': rebuilt_sha,
        'competitionAcceptancePassed': False,
        'officialSubmissionCompleted': False,
    }
    atomic_write(RESULTS_PATH, json_bytes(results), 0o644)
    return results


if __name__ == '__main__':
    try:
        print(json.dumps(build(), ensure_ascii=False, sort_keys=True))
    except Exception as error:
        print(json.dumps({'status': 'failed', 'reason': str(error)}, ensure_ascii=False), file=sys.stderr)
        raise
