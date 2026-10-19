# Production Bubblewrap Supervisor Development Check

Recorded: 2026-10-18 16:28:58 UTC (2026-10-19 in Asia/Shanghai)

Status: development evidence only. This report does not pass G0 or T20 and does not certify complete production isolation.

## Change

When a strict CLI profile enables isolated shell or Git, `production-launcher` now creates a private run scratch directory and starts a same-run Python supervisor before applying the Landlock domain to the Node CLI. The CLI receives only the supervisor endpoint and pinned helper/bwrap digests. It passes the structured launcher through `runProfile()` to `ProtectedSession`; direct Bubblewrap launch remains available for evaluator and test callers.

Shell requests carry the command, working directory, exact file mounts, descriptor indexes, deadline and output limit. The broker checks canonical authorized roots, source and received-FD device/inode identity, open mode, target scope, and resource budgets before constructing Bubblewrap arguments. Git requests carry a sanitized task snapshot and its device/inode identity; the broker confines the snapshot to the current scratch directory, accepts only the command allowlist, and applies bounded stdin, output and execution time. The supervisor verifies the pinned `/usr/bin/bwrap` digest for each request, runs Bubblewrap as its sibling rather than as a Landlock-restricted child, and terminates active jobs on cancellation, timeout, output overflow, client disconnect or shutdown. The CLI closes the supervisor before removing its owned scratch directory.

## Verification

The source-bound development check [`verification-development-20261018T162858Z.json`](verification-development-20261018T162858Z.json) passed frozen install, typecheck, all 321 tests, build, imports of 24 compiled modules and compiled CLI help. It recorded 120 source hashes, all stable across checks; the pinned adjacent dsh checkout was clean. `competitionAcceptancePassed` remains false, with zero live model requests and zero human approval runs.

Supervisor-specific regressions cover a real Bubblewrap shell probe, authorized file reads/writes, rejection of paths outside the configured grant, a production CLI shell read under Landlock, Git status/commit/push, rejection of a snapshot outside run scratch, and supervisor/scratch cleanup. These use local fixtures and scripted model responses. They validate this host's execution path, not autonomous model behavior.

## Limits

The main CLI still shares the host mount, PID and network namespaces. Landlock reports ABI-4 partial filesystem enforcement and provides no network rules; the supervisor does not add process-wide egress control. These tests do not establish denial of every metadata operation, dynamic mount replacement resistance, protection from arbitrary concurrent same-UID processes, full temporary-disk accounting, every production profile combination, or a complete host boundary for native filesystem access, logs, spill files, attachments and child processes. A clean-directory deployment replay of this source version has not yet been recorded.

The local script model, simulated approval paths, missing matching tokenizer evidence, missing live endpoint run, and missing legal and official-submission evidence remain unchanged. G0—G5 stay open; 2026-10-22 remains the user-specified delivery target, not a verified official deadline.
