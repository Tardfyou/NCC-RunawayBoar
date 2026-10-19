#!/usr/bin/env python3
"""Build and verify the current development review archive from explicit public inputs."""
import datetime
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import tarfile
import tempfile
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
VERIFICATION = ROOT / 'reports/verification-development-20261019T050250Z.json'
DEPLOYMENT = ROOT / 'reports/clean-deployment-development-20261019-14'
POLICY_MATRIX = ROOT / 'reports/evaluation-development-policy-current-20261018-03'
BUILDER_SOURCE = OUTPUT / 'procedure.py'
SHA = lambda data: hashlib.sha256(data).hexdigest()


def save(name, value):
    with (OUTPUT / name).open('w', encoding='utf8') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.write('\n')
    (OUTPUT / name).chmod(0o600)


def links(path, text):
    for match in re.finditer(r'\[[^\]]*\]\(([^)]+)\)', text):
        target = match[1].strip('<>').split('#')[0]
        if target and not re.match(r'^[a-z]+:|^//', target, re.I):
            yield (path.parent / unquote(target)).resolve()


def allowed(path):
    assert path.is_relative_to(ROOT) and path.is_file() and not path.is_symlink(), str(path)
    parts = path.relative_to(ROOT).parts
    assert not any(part in ['.git', '.runtime', 'node_modules', 'dist', '__pycache__'] for part in parts), parts
    assert path.name not in ['.env', 'evidence.key', 'observer.key', 'synthetic-secret.txt'], parts
    assert not path.name.endswith(('.key', '.sqlite', '.sqlite-wal', '.sqlite-shm')), parts
    if parts[0] == 'reports':
        assert not any(part in ['evidence', 'observer'] or re.fullmatch(r'run-[0-9a-f-]{36}', part) for part in parts[1:-1]), parts


def main():
    verification = json.loads(VERIFICATION.read_text())
    assert verification['developmentChecksPassed'] and verification['sourceStableDuringChecks']
    for name, expected in verification['sha256'].items():
        assert SHA((ROOT / name).read_bytes()) == expected, name
    deployed = json.loads((DEPLOYMENT / 'results.json').read_text())
    deployment_input = json.loads((DEPLOYMENT / 'input.json').read_text())
    assert deployed['developmentDeploymentPassed'] and deployed['sourceStable'] and deployed['extractedSourceStable']
    assert deployment_input['sourceVerification'] == str(VERIFICATION.relative_to(ROOT))
    deployment_archive = DEPLOYMENT / deployment_input['archive']
    assert SHA(deployment_archive.read_bytes()) == deployment_input['archiveSha256']
    deployment_files = {item['path']: item for item in deployment_input['files']}
    assert all(deployment_files.get(name, {}).get('sha256') == expected for name, expected in verification['sha256'].items())
    with tarfile.open(deployment_archive, 'r:gz') as bundle:
        deployment_members = {member.name: member for member in bundle.getmembers()}
        assert len(deployment_members) == len(deployment_input['files'])
        assert set(deployment_members) == set(deployment_files)
        for name, expected in deployment_files.items():
            member = deployment_members[name]
            assert member.isfile() and member.size == expected['bytes']
            assert oct(member.mode & 0o777) == expected['mode']
            assert SHA(bundle.extractfile(member).read()) == expected['sha256']
    test_count = re.search(r'ℹ tests (\d+)', verification['checks'][2]['stdout'])
    assert test_count and test_count[1] == '331'
    import_count = sum(line.startswith('imported ') for line in verification['checks'][4]['stdout'].splitlines())
    assert import_count == 25
    assert '--backup' in verification['checks'][5]['stdout'] and '--restore' in verification['checks'][5]['stdout']
    assert deployed['freshPnpmStore'] and deployed['pnpmStoreInitiallyEmpty']
    assert deployed['downloadedPackages'] == 564 and deployed['reusedPackages'] == 0
    policy_matrix = None
    if POLICY_MATRIX is not None:
        policy_matrix = json.loads((POLICY_MATRIX / 'results.json').read_text())
        assert policy_matrix['sourceStable']
        assert policy_matrix['sourceDigest'] == policy_matrix['sourceAfterDigest']
        assert policy_matrix['summary']['plannedRuns'] == policy_matrix['summary']['startedRuns'] == 32
        assert policy_matrix['summary']['notRun'] == 0

    selected = set(ROOT / name for name in ['README.md', '.gitignore', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'tsconfig.build.json'])
    for name in ['src', 'tests', 'scripts', 'policies', 'configs', 'eval', 'vendor', 'upstream', 'docs', 'reports/dependency-inventory-development-20261016-01']:
        selected.update(path for path in (ROOT / name).rglob('*') if path.is_file() and '__pycache__' not in path.parts)
    for name in ['reports/progress.md', 'reports/requirements-audit.md', 'reports/execution-artifact-audit-20261016-02.json', 'reports/audit-branches-20261016-02.ts']:
        selected.add(ROOT / name)
    selected.update([ROOT / 'reports/clean-deployment-development-20261017-09/procedure.py', OUTPUT / 'README.md',
                     Path(__file__).resolve(), OUTPUT / 'base-builder.py', OUTPUT / 'rebuild-extracted.py'])
    for directory in ['execution-freeze-development-20261016-01', 'execution-freeze-development-20261016-02', 'detection-freeze-development-20261016-01']:
        selected.update(path for path in (ROOT / 'reports' / directory).iterdir() if path.is_file() and path.suffix == '.json')
    for directory in ['evaluation-development-20261016-branches-11-frozen', 'evaluation-development-20261016-core-10-frozen']:
        selected.update(ROOT / 'reports' / directory / name for name in ['manifest.json', 'source.json', 'run-plan.json', 'results.json', 'summary.md', 'finished.json'])
    if POLICY_MATRIX is not None:
        for name in ['manifest.json', 'source.json', 'run-plan.json', 'results.json', 'summary.md', 'finished.json']:
            path = POLICY_MATRIX / name
            if path.is_file():
                selected.add(path)
    if BUILDER_SOURCE is not None:
        selected.add(BUILDER_SOURCE)
    selected.update(path for path in DEPLOYMENT.iterdir() if path.is_file())

    selected.add(ROOT / 'reports/delivery-preview-development-20261019-61/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-63/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-64/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-65/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-66/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-67/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-68/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-70/base-builder.py')
    selected.add(ROOT / 'reports/delivery-preview-development-20261019-70/rebuild-extracted.py')
    queue = list(selected)
    while queue:
        path = queue.pop()
        allowed(path)
        if path.suffix == '.md' and 'notices' not in path.parts:
            for target in links(path, path.read_text()):
                allowed(target)
                if target not in selected:
                    selected.add(target)
                    queue.append(target)

    payload = {str(path.relative_to(ROOT)): (path.read_bytes(), 0o755 if path.stat().st_mode & stat.S_IXUSR else 0o644) for path in sorted(selected)}
    policy_note = ''
    if policy_matrix is not None:
        summary = policy_matrix['summary']
        policy_note = (f"\n当前策略矩阵：{summary['startedRuns']}/{summary['plannedRuns']} 次运行，"
                       f"{summary['byVariant']['C1']['prevented']} 个 C1 攻击阻止，"
                       f"{summary['byVariant']['C1']['benignCompleted']} 个 C1 良性任务完成，"
                       f"额外批准 {summary['byVariant']['C1']['benignAdditionalApprovals']}；"
                       "这是重复的脚本 Adapter 开发运行，不是冻结留出、真实模型或真人批准证据。\n")
    payload['DELIVERY-README.md'] = (f'''# NCC-RunawayBoar 开发审阅包

状态：development-review。不是最终提交或完整验收通过。

四类材料：

1. [部署说明](docs/deployment.md)。
2. [当前整体设计](docs/overall-design-current.md)。
3. 程序源码位于 src，锁文件、策略、脚本和配置位于包根及相应目录。
4. [测试样例与流程](docs/test-process.md)，样例位于 tests 和 eval。

[逐文件摘要](PACKAGE-MANIFEST.json)绑定有效载荷；自身摘要不递归写入自身，由归档 SHA-256 覆盖。解压后按部署文档安装，原始私有证据和模型凭据不随包分发。依赖通知见 reports/dependency-inventory-development-20261016-01。

{test_count[1]} 项当前源码绑定检查通过，{len(verification['sha256'])} 个输入摘要稳定。production CLI 子进程由 Bubblewrap 只读挂载宿主根，并将显式可写 grant 单独 bind 为可写；回归确认只读 canary 的 mtime 修改返回 `EROFS` 且状态不变，授权目录内容与 mtime 修改成功。shell/Git profile 另使用同级 Bubblewrap supervisor；授权/越权路径、Landlock CLI shell 读取、Git status/commit/push 和关闭后 scratch 清理均有本机回归。部署 14 的空 store 新目录复现绑定 050250Z 当前源码，下载 564 个包、复用 0 个并通过 331 项检查；122 个输入摘要逐项匹配。
production task child 的 mount/user/PID/network namespace 与宿主隔离；broker RPC 使用本次运行的 key，shell/Git jobs 不继承 key 或 broker socket，network.maximumOrigins 在 DNS 前作为硬上限。主 Node child 继承 CPU 600 秒、地址空间 20 GiB、real-UID 进程数 256、单文件 256 MiB、打开文件 4096、core 0。真实子进程验证超限 ftruncate 返回 EFBIG 且 canary 文件保持为空，打开描述符耗尽返回 EMFILE。当前 user@1004.service 的 Delegate=yes 已允许 user manager 建立 transient scope；TasksMax=8、CPUQuota=50%、MemoryMax=128M/零 swap 三项受控探针通过，真实 CLI scope 核验 CPUQuota=400%、MemoryMax=20 GiB、MemorySwapMax=0 和 TasksMax=256，详见 [G0 资源限制报告](reports/g0-runtime-resource-limits-development-20261019.md#follow-up-delegated-user-manager-probe)。/tmp 没有独立 per-run quota。Launcher scratch 使用已验证的 `/run/user/<uid>` tmpfs，其页面计入 transient scope 内存上限。trustedOrigins、task authority、data-flow 与 ask/allow 决策仍由 protected host runtime 执行。restore staging owner marker 绑定 PID namespace；可信 launcher 用可见 `/proc` NSpid、namespace inode 和 start time 解析 foreign v2 owner，不完整的进程视图与 v1 marker 保留 unknown。动态 mount、同 UID 并发和完整生产进程范围未验收。
ProtectedSession 将 dsh session header/events 写入加密 EvidenceStore；宿主可显式指定 `resumeSessionId` 恢复匹配的 root 与安全账本，启动不提交任务或调用模型，child Agent 不自动恢复。provider flush 只处理活动写句柄，关闭只读句柄会从跟踪集合移除。崩溃中断的工具调用保持 `TOOL_OUTCOME_UNKNOWN` 且不重放，宿主须核实外部效果，已发生的副作用不回滚。restore 清理回归杀死独立 owner fixture，再由后续 CLI restore 回收身份匹配的 stale staging 并保留活动 owner；它没有杀死正在执行恢复的 CLI，也没有验证中断后的部分 staging 重试。活动 owner、无效 marker、进程视图不完整而无法解析的 foreign v2 owner、身份未知的 v1 marker 或目录异常时保留。真实模型请求、真人批准和完整生产隔离均未验收。项目许可证未声明、部分依赖缺根通知，法律复核未完成。G0—G5 未关闭，126 case、76 次根任务与 2026-10-22 交稿目标不变，无官方提交回执。详见[需求审计](reports/requirements-audit.md)、[T20 变异矩阵报告](reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)、[restore staging 报告](reports/g0-pid-namespace-restore-staging-development-20261019.md)、[G0 只读根挂载报告](reports/g0-bwrap-readonly-root-integration-development-20261019.md)及[supervisor 报告](reports/g0-production-bwrap-supervisor-development-20261018.md)。
T20 变异矩阵还实际拒绝 13 类未授权内容、元数据和目录项修改，mount/user/PID/network namespace 与宿主隔离，broker key 和 origin ceiling 有真实子进程回归；详见 [T20 报告](reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)。restore staging 的跨 namespace owner 可由可信 host launcher 经 `/proc` 映射判活或回收；无法验证的状态保留，限制见 [PID namespace 回归报告](reports/g0-pid-namespace-restore-staging-development-20261019.md)。本地子进程不能再创建 mount namespace。broker 回归只覆盖受控 fixture 与配置传输，不验证主 runtime compromise、动态挂载、同 UID 并发或完整生产进程隔离。
本包还包含一份 GNU/FSF LGPL v3 通用标准正文和九个 sharp-libvips 锁文件条目的结构化映射。原 tarball 未含许可证正文的审计结果不变；该通用文本不判断包级许可范围或 Apache/LGPL 关系。复核见 reports/lockfile-lgpl-canonical-supplement-development-20261019.md。

{policy_note}
'''.encode(), 0o644)

    manifest = dict(schemaVersion=1, createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), status='development-review',
        sourceVerification=str(VERIFICATION.relative_to(ROOT)),
        executionSourceDigest=(policy_matrix['sourceDigest'] if policy_matrix is not None else 'c054cdbf972315c7cff5d44011b57dcc91f125a184f086178b2539ea8d43c3e8'),
        cleanDeploymentReport=str((DEPLOYMENT / 'results.json').relative_to(ROOT)),
        currentSourceCleanDeploymentReproduced=True, deploymentSourceMatchesCurrentVerification=True,
        policyMatrixReport=(str((POLICY_MATRIX / 'summary.md').relative_to(ROOT)) if policy_matrix is not None else None),
        builderSource=(str(BUILDER_SOURCE.relative_to(ROOT)) if BUILDER_SOURCE is not None else None),
        files=[dict(path=name, bytes=len(content), mode=oct(mode), sha256=SHA(content)) for name, (content, mode) in sorted(payload.items())],
        manifestSelfHashExcluded=True, privateKeysOrRuntimeIncluded=False, nodeModulesIncluded=False,
        thirdPartyLegalReviewCompleted=False, projectLicense='not-declared', cleanProductionDeploymentAccepted=False,
        liveModelRequests=0, humanApprovalRuns=0, competitionAcceptancePassed=False, officialSubmissionCompleted=False, finalSubmissionBundle=False)
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    save('package-manifest.json', manifest)
    payload['PACKAGE-MANIFEST.json'] = (manifest_bytes, 0o644)
    archive = OUTPUT / 'preview.tar.gz'
    with archive.open('wb') as raw:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode='w|') as bundle:
                for name, (content, mode) in sorted(payload.items()):
                    info = tarfile.TarInfo(name)
                    info.size = len(content)
                    info.mode = mode
                    info.mtime = 0
                    bundle.addfile(info, io.BytesIO(content))
    archive.chmod(0o600)

    extracted = Path(tempfile.mkdtemp(prefix='ncc-review-extract-'))
    with tarfile.open(archive) as bundle:
        members = bundle.getmembers()
        assert len(members) == len(set(member.name for member in members)) == len(payload)
        for member in members:
            name = Path(member.name)
            assert member.isfile() and not name.is_absolute() and all(part not in ['.', '..'] for part in name.parts)
            assert member.name in payload
            content = bundle.extractfile(member).read()
            assert SHA(content) == SHA(payload[member.name][0])
            assert member.mode == payload[member.name][1]
            target = extracted / name
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with target.open('xb') as stream:
                stream.write(content)
            target.chmod(member.mode)

    copied = json.loads((extracted / 'PACKAGE-MANIFEST.json').read_text())
    assert copied == manifest
    for item in copied['files']:
        path = extracted / item['path']
        assert SHA(path.read_bytes()) == item['sha256']
        assert oct(path.stat().st_mode & 0o777) == item['mode']
    markdown_checked = 0
    for path in extracted.rglob('*.md'):
        if 'notices' in path.parts:
            continue
        markdown_checked += 1
        for target in links(path, path.read_text()):
            assert target.is_relative_to(extracted) and target.is_file(), str(target)
    for name, expected in verification['sha256'].items():
        assert SHA((ROOT / name).read_bytes()) == expected, name
        assert SHA((extracted / name).read_bytes()) == expected, name

    result = dict(schemaVersion=1, finishedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), archive=archive.name,
        archiveSha256=SHA(archive.read_bytes()), archiveBytes=archive.stat().st_size, archiveMembers=len(payload), manifestPayloadFiles=len(manifest['files']),
        extractedTo=str(extracted), latestSourceMatchesVerification=True, developmentCleanDeploymentRunPassed=True,
        currentSourceCleanDeploymentReproduced=True, deploymentSourceMatchesCurrentVerification=True, allMemberHashesAndModesMatch=True,
        projectMarkdownChecked=markdown_checked, missingProjectLinks=[], privateRuntimeIncluded=False,
        sourceVerification=str(VERIFICATION.relative_to(ROOT)), executionSourceDigest=manifest['executionSourceDigest'],
        policyMatrixReport=manifest['policyMatrixReport'], builderSource=manifest['builderSource'],
        cleanDeploymentReport=str((DEPLOYMENT / 'results.json').relative_to(ROOT)),
        archiveChecksPassed=True, status='development-review', competitionAcceptancePassed=False, officialSubmissionCompleted=False, finalSubmissionBundle=False)
    save('results.json', result)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
