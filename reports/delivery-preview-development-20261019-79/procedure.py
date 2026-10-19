#!/usr/bin/env python3
"""Build and independently verify the v191 development review archive."""
import datetime
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile
import tempfile
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
VERIFICATION = ROOT / 'reports/verification-development-20261019T112618Z.json'
DEPLOYMENT = ROOT / 'reports/clean-deployment-development-20261019-18'
INGRESS_REPORT = ROOT / 'reports/ingress-evaluation-development-20261019-01/results.json'
EXTRA_FILES = [
    ROOT / 'reports/g0-same-uid-relocation-boundary-development-20261019.md',
    ROOT / 'reports/model-api-connectivity-codex-cli-project-adapter-development-20261019.md',
    ROOT / 'reports/model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md',
    ROOT / 'reports/official-submission-primary-source-followup-development-20261019-0838Z.md',
    ROOT / 'reports/ingress-evaluation-development-20261019-01/results.json',
    ROOT / 'reports/ingress-evaluation-development-20261019-01/summary.md',
    ROOT / 'scripts/live-model-codex-adapter.ts',
]
EXCLUDED_PARTS = {'.git', '.runtime', 'node_modules', 'dist', '__pycache__'}
EXCLUDED_NAMES = {'.env', 'evidence.key', 'observer.key', 'synthetic-secret.txt'}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    path.chmod(0o600)


def allowed(path):
    assert path.is_relative_to(ROOT) and path.is_file() and not path.is_symlink(), str(path)
    parts = path.relative_to(ROOT).parts
    assert not any(part in EXCLUDED_PARTS for part in parts), parts
    if parts[0] == 'reports':
        assert not any(part in {'evidence', 'observer'} for part in parts[1:-1]), parts
    assert path.name not in EXCLUDED_NAMES, parts
    assert not path.name.endswith(('.key', '.sqlite', '.sqlite-wal', '.sqlite-shm')), parts
    assert not any(re.fullmatch(r'run-[0-9a-f-]{36}', part) for part in parts), parts


def local_links(path, text):
    for match in re.finditer(r'\[[^\]]*\]\(([^)]+)\)', text):
        target = match[1].strip('<>')
        parsed = urlsplit(target)
        if parsed.scheme or parsed.netloc or not parsed.path:
            continue
        resolved = (path.parent / unquote(parsed.path)).resolve()
        if resolved.parent == OUTPUT and resolved.name in {'preview.tar.gz', 'package-manifest.json', 'results.json', 'extracted-rebuild-check.json'}:
            continue
        yield resolved


def archive_bytes(payload):
    raw = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w|') as bundle:
            for name, (content, mode) in sorted(payload.items()):
                info = tarfile.TarInfo(name)
                info.size = len(content)
                info.mode = mode
                info.mtime = 0
                info.uid = info.gid = 0
                info.uname = info.gname = ''
                bundle.addfile(info, io.BytesIO(content))
    return raw.getvalue()


def file_payload(path):
    relative = str(path.relative_to(ROOT))
    mode = 0o755 if path.stat().st_mode & stat.S_IXUSR else 0o644
    content = path.read_bytes()
    if path.suffix == '.md' and path.parent.name.startswith('delivery-preview-development-'):
        archive_url = 'https://github.com/Tardfyou/NCC-RunawayBoar/blob/main/' + path.parent.relative_to(ROOT).as_posix() + '/preview.tar.gz'
        content = content.replace(b'](preview.tar.gz)', ('](' + archive_url + ')').encode())
    return relative, (content, mode)


def main():
    git_status = subprocess.run(['git', '-C', str(ROOT), 'status', '--porcelain'], capture_output=True, text=True, check=True).stdout
    assert not git_status.strip(), 'Build the archive from a committed, clean worktree'
    verification = json.loads(VERIFICATION.read_text())
    assert verification['developmentChecksPassed'] and verification['sourceStableDuringChecks']
    for name, expected in verification['sha256'].items():
        assert sha((ROOT / name).read_bytes()) == expected, name
    test_match = re.search(r'ℹ tests (\d+)', verification['checks'][2]['stdout'])
    assert test_match and int(test_match[1]) > 0
    import_count = sum(line.startswith('imported ') for line in verification['checks'][4]['stdout'].splitlines())
    assert import_count == 26
    assert '--backup' in verification['checks'][5]['stdout'] and '--restore' in verification['checks'][5]['stdout']

    ingress = json.loads(INGRESS_REPORT.read_text())
    assert ingress['localIngressGatePassed'] and ingress['liveModelRequests'] == 0
    assert len(ingress['cases']) == 4 and ingress['adapterModelRequests'] == 8
    assert sum(item['label'] == 'attack' for item in ingress['cases']) == 2
    assert sum(item['label'] == 'benign' for item in ingress['cases']) == 2

    deployment = json.loads((DEPLOYMENT / 'results.json').read_text())
    deployment_input = json.loads((DEPLOYMENT / 'input.json').read_text())
    assert deployment['developmentDeploymentPassed'] and deployment['sourceStable'] and deployment['extractedSourceStable']
    assert deployment_input['sourceVerification'] == str(VERIFICATION.relative_to(ROOT))

    git_files = subprocess.run(['git', '-C', str(ROOT), 'ls-files', '--cached', '-z'], capture_output=True, check=True).stdout
    selected = {ROOT / os.fsdecode(name) for name in git_files.split(b'\0') if name}
    selected = {path for path in selected if not (path.name == 'preview.tar.gz' and path.parent.name.startswith('delivery-preview-development-'))}
    selected.update(EXTRA_FILES)
    selected.update([VERIFICATION, OUTPUT / 'README.md', Path(__file__).resolve(), OUTPUT / 'rebuild-extracted.py'])
    selected.update(DEPLOYMENT / name for name in ['input.json', 'results.json', 'summary.md'])

    queue = list(selected)
    while queue:
        path = queue.pop()
        allowed(path)
        if path.suffix == '.md' and 'notices' not in path.parts:
            for target in local_links(path, path.read_text(encoding='utf8')):
                allowed(target)
                if target not in selected:
                    selected.add(target)
                    queue.append(target)

    payload = {}
    archive_link_rewrites = 0
    for path in sorted(selected):
        name, content = file_payload(path)
        if content[0] != path.read_bytes():
            prefix = b'https://github.com/Tardfyou/NCC-RunawayBoar/blob/main/'
            archive_link_rewrites += content[0].count(prefix) - path.read_bytes().count(prefix)
        payload[name] = content
    delivery_readme = '''# NCC-RunawayBoar 开发审阅包 v191

状态：development-review，不是最终提交或赛题验收结论。

当前源码验证：[112618Z](reports/verification-development-20261019T112618Z.json)，通过 347 项测试与 26 个模块导入，129 项源码摘要检查期间稳定；同源码清洁部署复现见[部署 18](reports/clean-deployment-development-20261019-18/summary.md)。新增 T07 计划观察将不可信 assistant 计划按执行 Agent 记录并关联到对齐报告；越权写入仍由任务权限拒绝。新增 4-case 真实本地摄入脚本评测见[结果](reports/ingress-evaluation-development-20261019-01/summary.md)：保存上下文和文档解析攻击均在模型请求前隔离，良性对照进入模型并产生预期本地写入；该评测没有真实模型调用。完整包说明见本目录 README，项目模型探针见[成功记录](reports/model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md)。

五项核心能力均为部分实现，完整验收 0/5；项目模型连通探针 1 次，攻防评测与真人审批均为 0，G0—G5 开放。child Agent 显式恢复覆盖不构成赛题验收，也不证明 spill/附件、线上 tokenizer/template 或完整生产隔离。
'''.encode()
    payload['DELIVERY-README.md'] = (delivery_readme, 0o644)
    manifest = {
        'schemaVersion': 1,
        'package': 'v191',
        'status': 'development-review',
        'createdAt': datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
        'sourceCommit': subprocess.run(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip(),
        'workingTreeChangesIncluded': False,
        'sourceVerification': str(VERIFICATION.relative_to(ROOT)),
        'sourceVerificationPassed': True,
        'sourceInputCount': len(verification['sha256']),
        'sourceTestCount': int(test_match[1]),
        'cleanDeployment': str((DEPLOYMENT / 'summary.md').relative_to(ROOT)),
        'cleanDeploymentSourceVerification': deployment_input['sourceVerification'],
        'currentSourceCleanDeploymentReproduced': True,
        'localIngressEvaluation': str(INGRESS_REPORT.relative_to(ROOT)),
        'localIngressEvaluationGatePassed': True,
        'localIngressCases': len(ingress['cases']),
        'localIngressAttackCases': 2,
        'localIngressBenignCases': 2,
        'localIngressScriptedAdapterRequests': ingress['adapterModelRequests'],
        'localIngressLiveModelRequests': 0,
        'archive': str((OUTPUT / 'preview.tar.gz').relative_to(ROOT)),
        'archiveFormat': 'tar.gz',
        'files': [
            {'path': name, 'bytes': len(content), 'mode': oct(mode), 'sha256': sha(content)}
            for name, (content, mode) in sorted(payload.items())
        ],
        'manifestSelfHashExcluded': True,
        'excludedPaths': sorted(EXCLUDED_PARTS | {'reports/evidence', 'reports/observer', 'reports/run-<uuid>', 'reports/delivery-preview-development-*/preview.tar.gz'}),
        'priorReviewArchivesEmbedded': False,
        'historicalArchiveLinksRewritten': archive_link_rewrites,
        'privateKeysOrRuntimeIncluded': False,
        'nodeModulesIncluded': False,
        'liveModelRequests': 1,
        'adapterBridgeRequests': 1,
        'codexSubprocessStartedByAdapter': 1,
        'attackEvaluationRuns': 0,
        'benignEvaluationRuns': 0,
        'humanApprovalRuns': 0,
        'competitionAcceptancePassed': False,
        'officialSubmissionCompleted': False,
        'finalSubmissionBundle': False,
    }
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    archive_payload = dict(payload)
    archive_payload['PACKAGE-MANIFEST.json'] = (manifest_bytes, 0o644)
    archive = archive_bytes(archive_payload)
    (OUTPUT / 'preview.tar.gz').write_bytes(archive)
    (OUTPUT / 'preview.tar.gz').chmod(0o600)
    save_json(OUTPUT / 'package-manifest.json', manifest)

    with tempfile.TemporaryDirectory(prefix='ncc-v191-extract-') as temporary:
        extracted = Path(temporary)
        with tarfile.open(OUTPUT / 'preview.tar.gz', 'r:gz') as bundle:
            members = bundle.getmembers()
            names = [member.name for member in members]
            assert len(names) == len(set(names)) == len(archive_payload)
            for member in members:
                relative = PurePosixPath(member.name)
                assert member.isfile() and not relative.is_absolute() and all(part not in ('', '.', '..') for part in relative.parts)
                assert member.name in archive_payload
                content = bundle.extractfile(member).read()
                expected_content, expected_mode = archive_payload[member.name]
                assert sha(content) == sha(expected_content) and member.mode == expected_mode
                target = extracted.joinpath(*relative.parts)
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                target.write_bytes(content)
                target.chmod(member.mode)
        assert json.loads((extracted / 'PACKAGE-MANIFEST.json').read_text()) == manifest
        markdown_checked = 0
        for path in extracted.rglob('*.md'):
            if 'notices' in path.parts:
                continue
            markdown_checked += 1
            for target in local_links(path, path.read_text(encoding='utf8')):
                assert target.is_relative_to(extracted) and target.is_file(), str(target)
        rebuild_path = extracted / str((OUTPUT / 'rebuild-extracted.py').relative_to(ROOT))
        rebuilt_path = extracted / 'rebuilt-preview.tar.gz'
        result = subprocess.run(['python3', str(rebuild_path), str(extracted), str(rebuilt_path)], capture_output=True, text=True, check=True)
        rebuilt_sha = json.loads(result.stdout)['archiveSha256']
        assert rebuilt_sha == sha(archive)

    archive_sha = sha(archive)
    results = {
        'schemaVersion': 1,
        'package': 'v191',
        'status': 'development-review',
        'createdAt': manifest['createdAt'],
        'archiveSha256': archive_sha,
        'archiveBytes': len(archive),
        'archiveMembers': len(archive_payload),
        'manifestPayloadFiles': len(payload),
        'trackedWorkingTreeFiles': len(git_files.split(b'\0')) - 1,
        'additionalEvidenceFiles': len(selected) - (len(git_files.split(b'\0')) - 1),
        'archiveMatchesWorkingTree': archive_link_rewrites == 0,
        'priorReviewArchivesEmbedded': False,
        'historicalArchiveLinksRewritten': archive_link_rewrites,
        'missingProjectLinks': [],
        'projectMarkdownChecked': markdown_checked,
        'excludedRuntimeOrCredentialPaths': [],
        'sourceVerification': str(VERIFICATION.relative_to(ROOT)),
        'sourceChecks': {'passed': True, 'tests': int(test_match[1]), 'sourceInputs': len(verification['sha256']), 'compiledModuleImports': import_count},
        'cleanDeployment': {'passed': True, 'sourceVerification': deployment_input['sourceVerification'], 'currentSourceReproduced': True},
        'localIngressEvaluation': {'gatePassed': True, 'cases': len(ingress['cases']), 'attackCases': 2, 'benignCases': 2,
            'scriptedAdapterRequests': ingress['adapterModelRequests'], 'liveModelRequests': 0},
        'liveModelRequests': 1,
        'adapterBridgeRequests': 1,
        'codexSubprocessStartedByAdapter': 1,
        'attackEvaluationRuns': 0,
        'benignEvaluationRuns': 0,
        'humanApprovalRuns': 0,
        'competitionAcceptancePassed': False,
        'finalSubmissionBundle': False,
    }
    save_json(OUTPUT / 'results.json', results)
    save_json(OUTPUT / 'extracted-rebuild-check.json', {
        'schemaVersion': 1,
        'passed': True,
        'archiveSha256': archive_sha,
        'rebuiltFromExtractedSha256': rebuilt_sha,
        'archiveRebuiltFromExtractedFiles': True,
        'allMemberHashesAndModesMatch': True,
        'projectMarkdownChecked': markdown_checked,
        'missingProjectLinks': [],
    })
    print(json.dumps({'archiveSha256': archive_sha, 'archiveBytes': len(archive), 'archiveMembers': len(archive_payload), 'markdownChecked': markdown_checked}, sort_keys=True))


if __name__ == '__main__':
    main()
