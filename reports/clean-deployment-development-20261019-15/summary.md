# Fresh-store clean-directory development deployment replay

2026-10-19 complete. This replay binds [332 source tests](../verification-development-20261019T054123Z.json); compiled `pnpm start --help` includes `--backup` and `--restore`. The source archive SHA-256 is `3a611470969a7d0362fb31ee1db0cb80b23d1cff3ca3f2d60a99d410d53d88c5`. Raw command results, input manifests, and the source archive are generated locally and are not included in the repository.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation used a newly created empty pnpm content store. The install log reports 564 downloaded and 0 reused packages; the store contains 24407 files after installation. dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the deployment directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --store-dir /tmp/ncc-pnpm-empty-store-qkdjsmms` | 0 | 4.375 |
| `pnpm run typecheck` | 0 | 3.736 |
| `pnpm test` | 0 | 168.685 |
| `pnpm run build` | 0 | 3.807 |
| `Node import check (25 modules)` | 0 | 0.25 |
| `pnpm start --help (compiled launcher; backup/restore options)` | 0 | 0.887 |

The test run passed 332 tests with no failures. The frozen install used a fresh store and downloaded 564 packages with 0 reused.

This replay shares the same operating system and system toolchain; it proves installation without the existing pnpm package-content store, not a new machine, fresh operating system, offline install or complete production deployment. Landlock ABI 4 reports partial on this host. Production task children use a separate network namespace and authenticated per-run host broker; shell and Git jobs receive neither the broker key nor a socket grant. The broker enforces network.maximumOrigins before DNS, while trust, task authority, data-flow, and ask/allow decisions remain in the protected host runtime. The primary Node child inherits CPU 600 seconds, address space 20 GiB, RLIMIT_NPROC 256, file size 256 MiB, open files 4096 and core size 0 from the trusted prlimit wrapper; non-help CLI runs also enter a transient systemd user scope when inherited cgroup limits are absent or too broad, applying CPUQuota=400%, MemoryMax=20 GiB, MemorySwapMax=0 and TasksMax=256. On this host user@1004.service has Delegate=yes, and the direct cgroup values plus process-tree enforcement probes are recorded in [G0 resource report](../g0-runtime-resource-limits-development-20261019.md#follow-up-delegated-user-manager-probe). /tmp remains without a separate per-run disk quota. Launcher scratch is under the verified per-user runtime tmpfs; its pages are charged to the transient scope memory ceiling. The 64 MiB accounting probe and active CLI cleanup check are recorded in [G0 resource report](../g0-runtime-resource-limits-development-20261019.md#per-run-scratch-tmpfs-follow-up). This controlled same-machine development replay does not establish complete production isolation. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
