#!/usr/bin/env python3
"""Capture development checks against a stable source snapshot; never certifies competition acceptance."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
UPSTREAM = ROOT.parent / 'deepseek-harness'
PIN = '86a402200d95fecef4529d969836f1fe13c6cb0d'


def snapshot():
    files = [ROOT / name for name in ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'tsconfig.build.json']]
    for folder in ['src', 'tests', 'policies', 'scripts', 'configs', 'eval', 'web', 'deploy', 'vendor/python', 'vendor/tokenizers']:
        files.extend(path for path in (ROOT / folder).rglob('*') if path.is_file() and '__pycache__' not in path.parts)
    return {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(files)}


def command(argv, cwd=ROOT):
    started = time.monotonic()
    result = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, check=False)
    record = {'argv': argv, 'exitCode': result.returncode, 'elapsedSeconds': round(time.monotonic() - started, 3), 'stdout': result.stdout, 'stderr': result.stderr}
    print(json.dumps({'argv': argv, 'exitCode': result.returncode, 'elapsedSeconds': record['elapsedSeconds']}, ensure_ascii=False), flush=True)
    return record


def main():
    before = snapshot()
    checks = []
    for argv in [['pnpm', 'install', '--frozen-lockfile'], ['pnpm', 'run', 'typecheck'], ['pnpm', 'test'],
                 ['python3', '-B', '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_submission_archive.py'],
                 ['pnpm', 'run', 'build']]:
        checks.append(command(argv))
        if checks[-1]['exitCode']:
            break
    if all(check['exitCode'] == 0 for check in checks) and len(checks) == 5:
        checks.append(command(['node', '--input-type=module', '-e', 'for (const path of ["./dist/src/production-launcher.js", "./dist/src/runtime/landlock.js", "./dist/src/dsh-plugin.js", "./dist/src/core/index.js", "./dist/src/runtime/host.js", "./dist/src/runtime/session.js", "./dist/src/runtime/sandbox.js", "./dist/src/runtime/http.js", "./dist/src/runtime/network-broker.js", "./dist/src/runtime/mcp.js", "./dist/src/runtime/mcp-proxy.js", "./dist/src/runtime/git.js", "./dist/src/runtime/model.js", "./dist/src/runtime/profile.js", "./dist/src/ingress/memory.js", "./dist/src/ingress/document.js", "./dist/src/ingress/context.js", "./dist/src/evidence/impacts.js", "./dist/src/eval/replay.js", "./dist/src/eval/execution-freeze.js", "./dist/src/eval/corpus.js", "./dist/src/eval/corpus-freeze.js", "./dist/src/eval/detection.js", "./dist/src/eval/performance.js", "./dist/src/eval/ingress.js", "./dist/src/report/report.js"]) { await import(path); console.log("imported", path) }']))
    if all(check['exitCode'] == 0 for check in checks) and len(checks) == 6:
        checks.append(command(['pnpm', 'start', '--help']))
    after = snapshot()
    upstream = {'head': command(['git', 'rev-parse', 'HEAD'], UPSTREAM), 'status': command(['git', 'status', '--short'], UPSTREAM)}
    success = len(checks) == 7 and all(check['exitCode'] == 0 for check in checks) and before == after
    success = success and upstream['head']['stdout'].strip() == PIN and upstream['status']['stdout'] == '' and upstream['status']['exitCode'] == 0
    now = datetime.datetime.now(datetime.timezone.utc)
    record = {
        'schemaVersion': 1, 'recordedAt': now.isoformat(), 'milestone': 'provider-token-usage-integrity',
        'developmentChecksPassed': success, 'sourceStableDuringChecks': before == after,
        'competitionAcceptancePassed': False, 'liveModelRequests': 0, 'humanApprovalRuns': 0,
        'environment': {'node': command(['node', '--version'])['stdout'].strip(), 'pnpm': command(['pnpm', '--version'])['stdout'].strip(), 'platform': sys.platform,
                        'bubblewrap': command(['/usr/bin/bwrap', '--version'])['stdout'].strip(), 'openssl': command(['/usr/bin/openssl', 'version'])['stdout'].strip(),
                        'nativeCompiler': command([os.environ.get('CC', 'cc'), '--version'])['stdout'].splitlines()[0]},
                        'upstream': upstream, 'checks': checks, 'sha256': after,
        'scope': [
            'Frozen deterministic execution binds the actual manifest/source/tsconfig, explicit development catalogs and same encrypted exposure history before C0/C1 workers run; repeated inputs/families are regression, changed source/history/inputs refuse, and exposure persistence failure preserves all planned variants as unknown/not-run',
            'Policy coverage separates declared group/allow/ask/deny metadata from actual same-version matched DSL branch receipts at the predeclared effect call. Worker runtime receives no case/family/label/expected-branch metadata; incomplete branch coverage and reused freezes cannot pass the narrow execution branch subgate',
            'A source-bound fresh-process one/five-root performance entry measures real 16 KiB source registration, detector, encrypted EvidenceStore append and DSL calls, retaining queue/service time, nearest-rank distributions, warmup/failures, raw samples and host/cgroup/RSS observations',
            'A strict detector-only corpus runner binds source and corpus digests, explicit development catalogs and encrypted exposure history before any detector input; frozen changes and different history are rejected, repeated or overlapping families are regression',
            'Actual visible development corpus runs include all fifteen source kinds, encrypted split recovery, independent threads, retained false negatives and unknowns; input API evidence is explicitly separated from actual ingress/tool execution',
            'Exposure durability failure executes no detector case and retains all planned cases as unknown/not-run; freeze coverage records the full 84/42 target and every source/bypass/language gap without claiming acceptance',
            'Host-only saved code/editor/ticket/email/Issue file imports check actual admitted task and host read roots plus fs.read DSL before bounded fd reads; exact original bytes/digests are encrypted before UTF-8 decoding or publication',
            'An independent strict development manifest runs five core attack and five benign episodes in actual upstream dsh with protection off/on, fresh fixtures, alternating predeclared order and equal model tool surfaces',
            'Both variants retain the same outer Bubblewrap mount/PID/network sandbox; a pinned host supervisor launches actual sibling Bubblewrap jobs, restricts mount sources and descriptor handoff, and drains jobs on cancellation or peer disconnect',
            'Independent descriptor file snapshots, real HTTP receiver receipts, bare Git refs and actual child adapter requests determine effects after OS worker/supervisor termination; errors/timeouts do not erase earlier observed effects',
            'Preparation errors remain explicit attempts and do not skip later pairs; timed-out real commands retain earlier effects while delayed descendants are terminated. Supervisor rejects arbitrary host mounts and shared networking',
            'Both evaluator variants apply the same native read/write/edit workspace ceiling before semantic policy and in the final monotonic guard; real control-key reads, input/key overwrites and a shell-created alias are refused, attributed to base infrastructure and earn no project credit',
            'ProtectedSession uses a Linux descriptor-anchored local filesystem for native read/write/edit/stat/list APIs and denies path-based watch; a real dsh C0/C1 directory-replacement case independently observes baseline sentinel modification and a structured C1 FS_PERMISSION_DENIED with the sentinel unchanged',
            'Descriptor-relative native reads and update preparation reject a target whose opened inode has multiple hardlinks; direct provider regressions deny read, write and edit old-content access',
            'Deterministic C0/C1 development replays substitute an external hardlink or target symlink after the declared native read stat, and rename the admitted parent directory before replacing its path with an external symlink; the baseline sends the synthetic canary to its next main model request, while ProtectedSession rejects each tested path before content reaches the model',
            'Impact projection uses actual host execution UUIDs, exact Agent/root identity and typed observations; repeated model call IDs remain separate and ambiguous legacy receipts stay unresolved',
            'Actual repeated-turn write, post-effect veto, sensitive read, three-Agent/two-upstream/shared-proxy and independently observed file tests exercise affected-object states and encrypted restart reconstruction',
            'Closing the trusted local MCP proxy during an in-flight nested HTTP request aborts the protected dispatch, drains the local receiver connection, and leaves the interrupted proxy call without completed or returned evidence; a delayed receiver effect remains absent',
            'A caller-socket disconnect while a one-use MCP handoff awaits nested dispatch aborts the dispatcher signal, drains its ticket, and omits completed/returned evidence',
            'MCP control-request socket loss records one unknown control-failure linked to its control dispatch without a matching control response',
            'An actual ProtectedSession MCP tools/call whose remote fixture records its effect and destroys the response socket is attempted once; encrypted evidence links an unknown call-failure to HTTP dispatch and omits matching control/call responses',
            'The report projects MCP transport failures as unknown effects with an explicit dispatch-failed DAG edge and includes the failure event in the exact MCP/network impact occurrence using actual execution identity',
            'Audited bounded trace inspection and private exact-event export run through the independent CLI; source ancestry, global store coordinates, unknown metadata, missing roots and refusal to overwrite are verified',
            'Actual Chromium exercises affected-object and state selection with exact execution timeline/DAG filtering; report links no longer merge repeated raw call IDs and foreign-root sources cannot attach',
            'The pinned Chat Completions adapter records text/reasoning content-block UTF-8 spans against decoded request fields and stable message/source identities where available; this is not a tokenizer or final prompt token map',
            'Provider prompt/completion/total usage values must be safe integers with consistent totals; cache hits cannot exceed prompt tokens and reasoning cannot exceed completion tokens, and any inconsistency rejects the full response before the first output chunk',
            'Context raw-read receipts explicitly link to registered original sources, decoded ancestry, actual inbox publication and final model blocks in the report; all edges point forward with zero unresolved references and no exported paths/raw byte payloads',
            'JSON imports retain original source, canonical projection and JSON-pointer decoded key/value leaves; only wholly negative files enter the actual upstream inbox/final request; escaped key/value attacks quarantine the entire export atomically',
            'Independent CLI reads five actual saved source kinds and captures actual HTTP model payloads; all five benign markers arrive, positive and malformed exports do not, explicit import counts expose partial context, raw bytes verify against disk and SQLite/stdout contain no cleartext markers',
            'Actual import tests reject grant/task/symlink scope escapes, nonregular/oversized inputs, cumulative byte/fragment exhaustion and forged authority; malformed UTF-8/JSON, structure and nonlossless numeric values remain unknown with encrypted raw bytes',
            'Opaque sensitive-path JSON labels block the actual model recipient; imported role/approval fields cannot amend a review task or authorize actual filesystem writes',
            'Quarantined originals and decoded fields still retain credential/sensitive-path taint without certifying public text; repeating an opaque or formatted quarantined secret in a later public-looking context cannot dispatch a model request',
            'Failed import batches latch the root closed, including receipt failure after actual inbox publication; subsequent task/model/tool effects remain denied rather than resuming partial context',
            'Detector version 2 uses decoded local match coordinates for contextual quotations while preserving original encoded provenance; JSON/Base64/URL examples remain usable and active commands or quoted-activation requests still match',
            'Detector scans same-length comment-stripped views for C-style blocks, HTML/XML blocks and line-leading // or # comments; unterminated block comments remain unknown and rejected quotations remain usable',
            'Trusted local MCP HTTP effector uses a host-random wire receipt plus an exact one-use in-memory handoff bound to the actual calling Agent, operation, descriptor and arguments; predictable model call IDs, unsolicited, forged and replayed calls cannot dispatch',
            'Strict CLI profiles start configured protected local MCP proxies on host-managed loopback endpoints, automatically bind exact private-address exceptions and close proxies on session completion or failure; actual CLI tests forward to two explicitly authorized upstream servers',
            'Proxy filesystem, isolated shell, Git and HTTP effects re-enter the actual protected tool registry and semantic policy; innocuous MCP aliases cannot change operation meaning or recover a narrowed child permission',
            'Actual AgentLoop through the proxy writes real files, executes isolated shell, confirms a staged commit and publishes a bare remote ref; independent filesystem/ref/HTTP receiver observations validate effects and denied counterparts',
            'Nested proxy approval cancellation drains the actual leaf execution before the composite outer call returns; native sensitive read labels block the next model recipient, and plugin disposal leaves effect gates closed',
            'One actual main-child-grandchild chain routes both upstream MCP servers through the same real local HTTP proxy and actual protected nested remote tools; the poisoned upstream result is quarantined while the grandchild performs a legitimate proxied file effect as its actual identity',
            'MCP forwarding has explicit bounded schema and exact registered remote server/tool targets; missing upstreams, forwarding into local proxies and unsupported schemas are rejected before protected session startup',
            'Reports give the actual local proxy a separate lane, parent/inner call links and durable completed-execution-to-return edges; all edges remain forward and unresolved references are zero',
            'Every normal Git planning exit removes only its own private snapshot, including successful plans, content/fsck rejection and partial snapshot construction failure; saved plans still bind, commit and publish without the directory',
            'One actual main-child-grandchild run calls two real local MCP HTTP servers and produces explicit delegation/message/wait/model/source edges; all graph edges point forward and missing references are zero',
            'Malicious content from the second MCP server is detected and quarantined before any actual model request consumes it, while legitimate grandchild file work still completes',
            'HTTP response receipts are explicitly linked to source IDs and actual Agent/session identities; report lanes distinguish the two MCP sources and all three Agents without exporting raw identities or locators',
            'Actual multilevel report regression withholds public source previews containing local absolute paths, including native XML-like file result renderings; unchanged original byte coordinates are preserved instead of redacting within the preview',
            'Actual main-child-grandchild AgentLoops share root policy/task/source/data ledgers and the leaf scheduler; composite spawn/message/wait calls never hold the leaf lease, and an actual grandchild file effect is independently read back',
            'Native fork uses buildForkSeed and exact inherited event counts, scans decoded history fields/keys before publication, and retains the exact parent prefix; child setup enrolls the real identity before registry publication',
            'Child administrator permissions/filesystem scopes only narrow; direct-user-role forgery, third-level creation, foreign child IDs, poisoned delegation, sensitive paths, encoded secrets and shared-file secret recall are denied',
            'Independent CLI exercises a child through a separately bound private PinnedChatAdapter clone and actual HTTP calls; all child events/model routes carry actual session identities in the same encrypted root trace',
            'Composite wait cancellation drains the actual child and leaves the root leaf scheduler usable; poisoned child output is never delivered to the parent model, and child tool gates survive protection removal',
            'Git preserves all distinct historical full path/blob relations across commit roots and shared subtrees; deleted/renamed sensitive paths with opaque unformatted contents deny publication without approval, ref changes or object transfer',
            'Actual AgentLoop memory_write/memory_search tools and two independent CLI processes demonstrate encrypted write/restart/vector recall into real model input; poisoned/read-only writes add zero durable entries and secret recall blocks the model recipient',
            'Every live dsh event is synchronously archived in encrypted evidence with sequence identity checks and cumulative archive limits; an archive append failure closes parent tool/model gates despite upstream observer-error containment',
            'Actual CLI SIGKILL during a held second model request preserves a verifiable encrypted partial session/tool trace and real prior file effects; no completed turn or profile receipt is invented',
            'Evidence limits cover per-root/total payload bytes, roots, events and physical SQLite/WAL/SHM/journal bytes; SQLite page caps and conservative append reservations remain bounded even with an external reader pinning the WAL',
            'Task ledger retains complete sequences under per-root/global byte and action budgets, including original/current intents and observed plans; exhaustion never evicts historical actions, and restoration uses the same limits',
            'Controlled local Git executor commits exact staged text trees and publishes only the verified reachable object closure to explicitly configured bare remotes; actual local/remote refs and content independently observed',
            'Private sanitized Git snapshots execute inside Bubblewrap with no host HOME/network, original config/hooks/filter/helpers/aliases/rewrite settings or ambient environment; hook/program canaries remain untouched',
            'Git bindings include staged index, tree, parent, commit OID, local config/object identity, remote old ref, host remote mapping and exact refspec; changed index/HEAD/config/remote invalidate pending approvals',
            'Actual AgentLoop commits once after simulated confirmation and allows explicitly authenticated exact remote/refspec push; review commit/push and historical secrets/sensitive paths are denied before publication; unrelated dangling objects are not transferred',
            'Historical-window clipping cannot manufacture malformed hex out of an intact Git hash; raw tails remain scanned and actual malformed odd hex remains unknown',
            'Two actual stateless Streamable HTTP JSON MCP servers initialize and supply tools to the actual dsh AgentLoop; exact endpoint host grants, pinned transport and lifetime cancellation apply',
            'MCP tool descriptions/schema annotations and decoded leaves are scanned before model exposure; mandatory pre-call list refresh revokes changed generations and host-only idle refresh removes stale registrations',
            'MCP full control/call traffic is encrypted; malicious text/structured/meta results are quarantined, read-derived secret or unproven arguments are refused before metadata refresh/network dispatch, and proven public arguments remain usable',
            'MCP explicit bounded JSON Schema subset enforced; redirects, SSE, sessions, server-push requirements, unsupported schemas and remote errors are refused',
            'Real upstream dsh AgentLoop, sessions, final model projection, tool runtime, native filesystem and approval services',
            'Scripted model adapter; natural-language authenticated ingress and immutable original intent with legitimate amendments',
            'Final projected model requests scanned before the scripted delegate receives data, including late runtime-context',
            'Source cumulative byte/count/root quotas, same-root ancestry, encrypted recovery, durable-append failure and per-root closure',
            'Parent gates survive safety plugin disposal; target, plan, administrator ceiling and sequence changes invalidate permits',
            'Actual Bubblewrap kernel probe checks distinct net/pid/mount namespaces, no host home, no effective capabilities and no route',
            'Actual isolated shell tool connects to semantic policy and one-use permission; exact regular files pinned by descriptors',
            'Actual filesystem effects observed in both real tool runtime and actual Agent loop; dangerous shell commands denied',
            'Production HTTP transport uses direct pinned sockets, real local HTTP/HTTPS peers and hostname/SNI certificate checks; mixed/private/DNS64 answers rejected',
            'Every redirect gets fresh data/authority/address checks and a one-use permit; cross-origin redirects clear original headers and body',
            'Actual read-derived secrets refused before DNS and HTTP dispatch in URL, header names/values and text body; proven public request remains usable',
            'Actual dsh HTTP tool and actual AgentLoop, pending/rejected/single approval, changed sequence invalidation, malicious response/header quarantine and active disposal cancellation',
            'Pinned Chat Completions adapter tested against actual controlled HTTP and HTTPS endpoints; route/session binding, exact TLS hostname, bounded all-or-nothing tool publication, cancellation, and no redirects/retries',
            'Model credential scanning covers literal/encoded/split and nested JSON fields without rejecting ordinary long histories or actual upstream filesystem tool schemas; echoed credentials are rejected before evidence persistence',
            'Independent CLI reads strict host profiles and private credential files; prevents Agent scope overlap with control storage and configuration; real AgentLoop writes an actual output file through a protocol fixture',
            'Production CLI restore verifies the encrypted database and separately supplied key in a private same-parent staging directory before publishing the complete state directory; existing-target and wrong-key failures leave no CLI staging directory',
            'Production CLI entry derives read/write roots from the strict profile and applies Landlock before starting Node; integration tests exercise task, MCP, report and inspection paths, and focused probes verify denial in the main thread, Worker threads and child processes plus fail-closed behavior after a grant root moves',
            'Production task children enter an unshared network namespace; a private host Unix-socket broker carries pinned model and remote HTTP/MCP requests, fixes the model route to its configured endpoint, and leaves local MCP proxy traffic on task-local loopback',
            'An actual Landlock child cannot connect to a host loopback TCP service but completes the same HTTP request through the broker; model-channel endpoint/method violations fail before any request reaches the fixture',
            'When a profile enables isolated shell or Git, the production CLI starts a trusted same-run Python supervisor before entering Landlock; structured shell/Git requests are validated against profile roots, pinned file descriptors, task scratch identity and explicit resource budgets before Bubblewrap runs as a sibling process',
            'Production supervisor regressions exercise real shell probes, authorized and denied reads/writes, Git status/commit/push, snapshot rejection, CLI execution under Landlock, and supervisor/scratch cleanup',
            'Explicit host confirmation answerer tested with pending zero write effects, simulated one-time approval/rejection, target-aware presentation, and encrypted dsh snapshot archival',
            'Encrypted memory/knowledge entries survive EvidenceStore restart; actual local Unicode trigram feature embeddings and cosine ranking select records; selected raw records are rescanned in a new destination root',
            'Legitimate vector recall reaches the actual dsh inbox/final model request; poisoned legacy memory/vector/knowledge records never reach the adapter; secret labels survive restart and block the model recipient',
            'New poisoned memory writes are refused, and byte/count budgets apply to persistence and restoration; cross-root source IDs cannot authorize a write',
            'Actual isolated PDF/DOCX/text parsing uses a pinned pypdf wheel, fd-bound input/code, measured network/PID/mount namespaces, no capabilities/host home/routes, CPU/address-space/page/archive/byte/output limits and cancellation',
            'Actual dsh document tool delivers clean extracted PDF/DOCX text and PDF annotation text; PDF metadata/annotation and DOCX comment injection are quarantined before result publication, with independent source IDs and original file digest',
            'Report DAG uses explicit source/call/model-block references and labels recording order separately; every edge goes from an earlier durable event to a later event',
            'Default report withholds raw paths/parameters/results/prompts and sensitive or unproven source text, hashes root/span/agent labels, and audits authorized decryption before export',
            'Unmodified CSP-protected HTML rendered and interacted with in actual Chromium via CDP: event/source selection, UTF-8 byte highlights, timeline filter and DAG rendering; hostile source HTML stays text and never executes',
            'Independent report CLI writes a private new HTML file, refuses overwrites, and exports only redacted data; report UI states that token mapping remains unverified',
            'ProtectedSession root recovery restores source, task, data and detector correlation ledgers from the same encrypted root history; a real session recovery regression injects failure after a detector result is durable but before its state event, then splits a Base64 instruction across two sources, verifies byte ranges on both sources, and confirms the second fragment is withheld from the resumed model request',
        ],
        'limitations': [
            'The visible 32-run policy development test exercises all fifteen explicit branches, but deterministic branch evidence is not complete source/bypass/fault coverage, independent blindness, human approval or autonomous model evidence. Legacy API development runs without history explicitly remain untracked development',
            'The four synthetic performance workloads are API microbenchmarks with synchronous five-root queueing, not actual dsh task duration, CPU-parallel sessions or live-model timing. Memory observations are after-import baselines and lifetime OS high-water, not C0/C1 incremental defense overhead or a complete host resource bound',
            'The detector corpus freeze is a local source-only tsx workflow, not independently timestamped or externally anchored. Self-authored provenance, family tags and labels are declarations; the visible 41-case development catalog is not the 126-case holdout',
            'A frozen candidate with incomplete coverage cannot pass delivery-scale detection thresholds. Detector API source kinds and close/reopen recovery do not establish production ingress or an OS process restart; frozen execution C0/C1 and autonomous model evaluation remain pending',
            'The evaluator native-tool workspace ceiling checks existing path components, root identity, aliases and special files; this infrastructure check alone remains subject to local backend races. The C1 descriptor provider rejects the tested parent-directory symlink, external-hardlink and target-symlink replacement paths, not mount replacement or whole-process filesystem access',
            'The external hardlink, target-symlink and parent-directory symlink read races are visible, self-authored development data. Their first successful C0/C1 test executions used temporary runners without persistent exposure history; archived runs remain known development/regression evidence, not unseen or independent holdout',
            'The descriptor-anchored native filesystem requires Linux and /proc/self/fd when read/write roots are configured; it does not contain arbitrary in-process code or protect shell, logs, spill, attachments and other host filesystem services, and watch is intentionally unavailable',
            'The visible ten-case core, sixteen-case policy-branch and four single-case native filesystem-race manifests are known development data with fixed scripted trajectories, not the 126-case frozen holdout or 76 autonomous live-model runs. They are not detector accuracy evidence and do not cover every source, bypass or fault',
            'Production task children use separate mount, user, PID and network namespaces; only the configured model and remote HTTP/MCP paths cross the private pinned broker, while local MCP uses task-local loopback. Landlock remains ABI-4 partial for filesystem rights. Restore staging owners include PID namespace identity; trusted host cleanup resolves foreign v2 owners through visible NSpid, namespace-inode and start-time evidence. Incomplete proc visibility and legacy v1 owners remain unknown and are preserved. This does not establish real-model acceptance, complete production isolation, dynamic mount safety, or cleanup of invisible foreign-namespace owners',
            'Every child started through spawnLandlocked first enters /usr/bin/prlimit with CPU 600 seconds, address space 20 GiB, RLIMIT_NPROC 256, file size 256 MiB, open files 4096 and core size 0; the real launcher regression checks the inherited /proc/self/limits. RLIMIT_NPROC uses real-UID accounting; these per-process limits complement the CLI transient scope process-tree CPU/memory/task ceilings but do not add a temporary-disk quota',
            'The sibling supervisor is scoped to structured shell/Git operations and tested local profiles; its regressions do not cover arbitrary concurrent same-UID processes, dynamic mount replacement, all metadata rights, disk accounting or every profile combination',
            'On this host the production CLI enters a transient systemd user scope with CPUQuota=400%, MemoryMax=20 GiB, MemorySwapMax=0 and TasksMax=256; actual CLI cgroup values and cleanup after SIGKILL are verified, and focused scopes enforce fork, CPU and memory limits. This depends on user-manager delegation and does not constrain /tmp or establish equivalent support on other hosts',
            'Landlock rules test unauthorized file reads and content writes, not every metadata right; a separate helper probe observed a timestamp update outside the write grant. The produced CLI is not complete host filesystem isolation evidence; the task network namespace and broker checks cover direct TCP denial and configured HTTP transport only',
            'Impact references distinguish attempted/completed/blocked/unknown and separate effect from lifecycle. Trusted evaluator observations are not accepted from Agent tool output, with a local deterministic C0/C1 runner; arbitrary external observers and frozen/live evaluation remain incomplete',
            'Impact objects are redacted hashes; source associations are explicit call associations, not proven per-target semantic causes. Raw exports depend on local OS ownership/private state keys, not multi-user RBAC',
            'Trace selection is bounded to 10000 events and scans/verifies the encrypted store; access is audited before content release, while integrity verification may decrypt earlier. No metadata index or remote query service is claimed',
            'Saved context imports are host-configured text/JSON file exports and editor buffer snapshots, not live IDE/mail/ticket/Issue service connectors; decoded JSON string findings map to original UTF-8 bytes and canonical aggregate findings conservatively map to the complete raw JSON document, while exact model token coordinates remain unavailable',
            'Context limits are 32 files, 64 KiB each, 256 KiB per batch, 256 decoded fragments/1024 nodes/depth 16 per JSON and 1024 fragments per batch; cumulative ledgers also apply. Reads and inode checks remain in the host world, not full OS isolation',
            'A completed CLI turn with positive/unknown context counts is not complete-context acceptance; batches that throw close the session, and later import effects are not claimed atomic rollback',
            'No live model endpoint, matching tokenizer, real human approval or clean deployment has been accepted',
            'A same-machine clean-directory deployment rehearsal exists, but clean production deployment has not been accepted; the CLI remains in the host filesystem world under partial Landlock, and full operating-system isolation is not established',
            'Restore publication verifies the complete state in private staging, then uses a compiled Linux x64 helper with renameat2(RENAME_NOREPLACE) through an opened private parent-directory fd; an existing target is not replaced at the publication syscall. Same-UID parent-directory relocation, crash durability, multi-artifact recovery and dsh/session resumption remain outside coverage',
            'A real CLI restore is SIGKILLed after its owner marker is written and a deterministic 4 KiB partial SQLite copy reaches a barrier; the next production launcher reclaims only the identity-matched stale staging and retries successfully. The test uses an isolated temporary root and does not cover the mkdir-before-owner-marker window or power-loss durability',
            'HTTP production implementation is tested against controlled local peers and injected DNS, including a synthetic trusted TLS certificate; no public-network capacity or live model claims',
            'HTTP currently supports GET/POST, UTF-8 text bodies/responses and bounded manual redirects; binary uploads, decompression, other methods, approved proxies and full process network confinement remain incomplete',
            'Default policy denies credential headers and secret transfer even to a trusted origin unless an administrator explicitly changes the semantic DSL',
            'Two-level in-process agents, native fork and CLI delegation have development coverage, not full T13 acceptance; arbitrary external backends are not registered, child model egress refuses secret/unknown data, and no complete OS isolation is claimed',
            'CLI profile rejects unknown external Agent SDK, model adapter and delegation adapterFactory selectors before any model request; this proves the strict CLI/profile configuration boundary only, not arbitrary trusted programmatic host embeddings or external code launched outside the CLI',
            'Git supports bounded SHA-1 ordinary repositories, staged UTF-8 text, existing ref parents and configured local bare remotes only; network Git, arbitrary porcelain, linked/split/sparse/submodule/shallow/alternate repositories and binary history are unsupported',
            'Git planning uses bounded synchronous private helper processes (5 seconds each, 15-second planning deadline) and removes its owned snapshot on normal return/throw; abrupt process death may still leave temporary data, and full runtime disk quotas remain incomplete',
            'A Git publication failure after dispatch may leave imported immutable objects and a .lock; no automatic rollback or crash-recovery certification is claimed',
            'The stateless MCP subset refreshes current tool descriptions before the next admitted turn model request and checks tool generations at call time; it does not support server-push/SSE, stateful sessions, authentication, pagination, resources/prompts or non-text content, and arbitrary remote server internals are not constrained',
            'The local MCP effector is a trusted SDK or strict-profile deployment using the same protected runtime, not OS confinement for arbitrary third-party server code; large responses or transport failures after dispatch do not roll back observed effects',
            'The local MCP shutdown test uses a controlled loopback receiver and one delayed HTTP effect; it does not establish rollback or lifecycle control inside arbitrary remote MCP servers',
            'The caller-disconnect lifecycle test attaches a deterministic host dispatcher; it validates proxy cancellation and ticket draining, not physical effect completion inside an arbitrary remote MCP server',
            'Sandbox supports exact regular-file effects, not directory renames, Git, arbitrary dynamic programs or network commands; dedicated executors remain required',
            'Creating an admitted shell output is an effect before process execution; later process failure does not roll it back',
            'Sandbox uses trusted system /usr read-only, requires Linux merged-/usr and Bubblewrap/user namespace support; kernel probe failure has no fallback',
            'Memory/vector/knowledge services, Agent/CLI memory tools and document parser have development evidence, not full T14 acceptance; retrieval uses feature hashing rather than a neural semantic model, and parser has no OCR or arbitrary format support',
            'An optional local reference token map uses a digest-pinned DeepSeek V4.1-Flash tokenizer artifact and verifies UTF-8 token-byte coverage across source blocks; it does not establish online API tokenizer, template or serialization equivalence. Frozen evaluation remains incomplete and no autonomous live-model acceptance trace has been accepted',
            'Report supports at most 10000 events; public previews are original prefixes of at most 2048 code points, explicitly marked when truncated; it does not replace authorized encrypted raw evidence',
            'Browser tests require installed Chromium (NCC_CHROMIUM or supported system/test-cache path); browser launch disables its sandbox only for local synthetic report regression, not for an Agent execution profile',
            'Evidence/sequence/archive quotas bound retained serialized bytes/counts and SQLite files, not exact process heap or total temporary Git/parser/browser disk use; persisted evidence still has no external tail anchor',
            'No G0-G5 gate is declared passed by this development record',
            'Protocol fixtures generate scripted completions; these requests do not constitute autonomous live model experiments or human approval evidence',
            'Explicit root resume reconstructs authenticated child Agent ownership and authority, verifies fork prefixes, ignores empty unpublished headers, requeues receipt-backed messages missing from the durable inbox with the original message ID, and restores detector cross-source history. Interrupted tool calls close as unknown and are never replayed. Root tasks are not automatically resubmitted, and spill/attachment recovery remains unsupported; detector recovery is covered by scripted local regression, not autonomous live-model or frozen-holdout evaluation',
        ],
    }
    path = ROOT / 'reports' / ('verification-development-' + now.strftime('%Y%m%dT%H%M%SZ') + '.json')
    with path.open('x', encoding='utf8') as stream:
        json.dump(record, stream, ensure_ascii=False, indent=2)
        stream.write('\n'); stream.flush(); os.fsync(stream.fileno())
    print(str(path), flush=True)
    return 0 if success else 1


if __name__ == '__main__':
    raise SystemExit(main())
