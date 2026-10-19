# G0 production runtime resource limits development verification

Date: 2026-10-19. This report records a resource-limit improvement and its development checks. It does not close G0/T20 or certify complete production isolation.

## Change

The production CLI's primary Node child previously did not inherit the resource ceilings already applied to structured shell and Git commands by their sibling Bubblewrap supervisor. `spawnLandlocked()` now starts the trusted `/usr/bin/prlimit` inside the Bubblewrap and Landlock boundary before executing the requested program. Missing `prlimit` fails closed.

The child inherits these soft and hard limits:

| Limit | Value |
|---|---:|
| CPU time | 600 seconds |
| Address space | 20 GiB |
| Processes (`RLIMIT_NPROC`) | 256 |
| Maximum file size | 256 MiB |
| Open file descriptors | 4096 |
| Core file size | 0 bytes |

An initial probe with 8 GiB allowed a plain Node process and compiled CLI help to start, but the source-mode production CLI could not instantiate the `tsx` WebAssembly parser. A 16 GiB source-mode probe failed as well; 20 GiB allowed it to start. The address-space test therefore exercises the production wrapper directly and checks `/proc/self/limits` in the launched Node process.

The production launcher now also places non-help CLI runs in a transient systemd user scope when the inherited cgroup does not already satisfy the configured ceilings. The scope applies `CPUQuota=400%`, `MemoryMax=20 GiB`, `MemorySwapMax=0` and `TasksMax=256`; inability to establish or verify the limits fails closed. A child already inside a sufficiently bounded cgroup does not create a nested scope.

## Per-run scratch tmpfs follow-up

At 2026-10-19 04:54 UTC, the launcher was changed to create its private scratch and broker directories under `/run/user/<uid>`. It requires that runtime directory to be canonical, owned by the current UID, mode `0700`, and backed by tmpfs; otherwise the launch fails closed. `HOME`, `TMPDIR`, `TMP` and `TEMP` point to the run scratch. `/run/user` remains visible after Bubblewrap's `--dev /dev` mount; an initial `/dev/shm` candidate was rejected after the production profile test showed that mount obscured the broker socket path.

The real profile `SIGKILL` regression reads the live CLI's `TMPDIR`, checks the tmpfs filesystem type and `0700` mode, then confirms that the run scratch directory is gone after the CLI scope stops. A separate transient scope with `MemoryMax=256M` and zero swap wrote 64 MiB under `/run/user/<uid>`: its `memory.stat` `shmem` rose from 0 to 67,108,864 bytes and `memory.current` from 7,958,528 to 75,857,920 bytes. This confirms that tmpfs payload pages consume the active run's cgroup memory budget on this host.

This provides a cgroup-accounted ceiling for active launcher scratch, shared with process memory: the effective scratch capacity is below the 20 GiB `MemoryMax`, and the user runtime tmpfs may impose a smaller host-level ceiling. It is not a separate filesystem/project quota, does not cap writes to explicitly authorized persistent roots, and does not establish cleanup for every crash point or every temporary artifact. Other deployment hosts still need the expected user runtime tmpfs and cgroup delegation.

## Verification

`tests/landlock.test.ts` first demonstrated the old behavior: CPU, address-space and file-size limits were unlimited, process count was 2,062,101 and open files were 1,048,576. The current real-launcher regression also performs operations against the two ceilings: `ftruncate` to 256 MiB + 1 returns `EFBIG` and leaves the granted canary file empty; opening `/dev/null` repeatedly reaches `EMFILE` after more than 4,000 descriptors. The complete Landlock file now passes 8/8, including namespace isolation, inherited limits, file-size/open-descriptor enforcement, main-thread/Worker/child-process Landlock denial, read-only mutation rejection and relocated-grant failure.

The production CLI test group covering impacts, profile, profile MCP and report passed 34/34 with the 20 GiB limit. The source-bound check [213504Z](verification-development-20261018T213504Z.json) passed frozen install, typecheck, 331/331 tests, build, 25 module imports and compiled CLI help; all 122 source inputs were stable. Fresh-store clean-directory deployment [09](clean-deployment-development-20261019-09/summary.md) repeated those checks, downloaded 564 packages and reused 0 from its initially empty pnpm store. Source and extracted-copy digests matched.

## Limits

`RLIMIT_NPROC` is accounted by real UID and is not an aggregate CPU or memory budget for one process tree. CPU time, address space, file size, open descriptors and core size are inherited per-process limits. Those rlimits by themselves do not provide aggregate process-tree CPU/address-space accounting, a cgroup memory or CPU quota, or a disk quota for `/tmp`, scratch data, logs, spill, attachments or all temporary files. The transient cgroup scope described below separately adds process-tree CPU, memory, swap and task ceilings on hosts with user-manager delegation. The shell/Git supervisor retains its tighter per-command limits.

The transient cgroup scope adds aggregate process-tree CPU, memory, swap and task ceilings for this CLI on hosts that provide the required systemd user delegation. Its tmpfs scratch pages share the 20 GiB memory ceiling, but systemd does not assign a separate per-run filesystem quota. The scope and its configured values were exercised on this host; other deployment hosts must provide equivalent delegation for the CLI to start when the inherited cgroup is unbounded.

Landlock ABI 4 still reports partial on this host. Dynamic mount replacement, arbitrary same-UID concurrency, all production profiles, full host-process coverage and complete temporary-resource lifecycle remain unverified. Real-model runs, human approvals, matching tokenizer evidence, legal review and official submission evidence remain outstanding; G0-G5 stay open.

## Initial direct session cgroup probe

At 2026-10-19 03:34 UTC, `/proc/self/cgroup` placed the inspecting process in `/user.slice/user-1004.slice/session-3651.scope` on cgroup v2. The scope and its parent `user-1004.slice` are owned by `root:root`; `test -w` returned false for both the scope and the parent `cgroup.subtree_control`. This probe correctly describes the direct session cgroup, but it did not inspect the separate user manager service or its delegation.


## Follow-up delegated user manager probe

At 2026-10-19 04:07 UTC, `systemctl show user@1004.service` reported `ActiveState=active`, `Delegate=yes` and `ControlGroup=/user.slice/user-1004.slice/user@1004.service`. Both `cgroup.controllers` and `cgroup.subtree_control` under that service listed `cpu memory pids`. The original conclusion that this host could not create a bounded child cgroup was incomplete because it checked only the direct session scope and user slice.

Three short-lived `systemd-run --user --scope` probes exercised the delegated interface:

| Setting | Workload | Observed result |
|---|---|---|
| `TasksMax=8` | Parent repeatedly forked children that each lived for 300 ms | Forking returned `EAGAIN` after 7 children |
| `CPUQuota=50%` | Two CPU-bound child workers ran for about one second | 1.058 seconds wall time; 0.530 child CPU seconds combined |
| `MemoryMax=128M`, `MemorySwapMax=0` | Python allocated and touched 192 MiB | Process terminated with status 137 |

The real CLI SIGKILL regression also reads the active run scope and checks `cpu.max=400000 100000`, `memory.max=21474836480`, `memory.swap.max=0` and `pids.max=256`. After termination it waits for the unit to disappear or become inactive with `TasksCurrent=0` and an empty `cgroup.procs`. These checks establish the mechanism on this development host only. The direct session scope itself still reports `cpu.max=max 100000`, `memory.max=max` and `pids.max=max`.

The initial `/tmp` observation was a shared root filesystem with 14 TiB total, 651 GiB available and 96% used; it was free-space telemetry, not a per-run quota. The current launcher scratch path now uses the tmpfs follow-up above. This evidence does not establish the capabilities of another production host or bound temporary files placed in other authorized roots.
