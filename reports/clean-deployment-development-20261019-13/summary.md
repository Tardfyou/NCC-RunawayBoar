# Fresh-store clean-directory development deployment replay

2026-10-19 complete. [Results](results.json) bind [331 source tests](../verification-development-20261019T041234Z.json); compiled `pnpm start --help` includes `--backup` and `--restore`. Input archive and file digests are in [input.json](input.json); source archive SHA-256 is `53947ed4b5aea5f9913a51ab54a19eb8b42b393d6f20eea36a93ff873edbda8f`.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation used a newly created empty pnpm content store. The install log reports 564 downloaded and 0 reused packages; the store contains 24407 files after installation. dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the deployment directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --store-dir /tmp/ncc-pnpm-empty-store-nq2x4_a1` | 0 | 4.839 |
| `pnpm run typecheck` | 0 | 3.872 |
| `pnpm test` | 0 | 171.082 |
| `pnpm run build` | 0 | 3.384 |
| `Node import check (25 modules)` | 0 | 0.282 |
| `pnpm start --help (compiled launcher; backup/restore options)` | 0 | 0.902 |

Raw test output is in [command-2.json](command-2.json): 331 passed, 0 failed. The exact install argv and fresh-store download details are in [command-0.json](command-0.json); package transfer is confirmed by `downloaded=564` and `reused=0`.

This replay shares the same operating system and system toolchain; it proves installation without the existing pnpm package-content store, not a new machine, fresh operating system, offline install or complete production deployment. Landlock ABI 4 reports partial on this host. Production task children use a separate network namespace and authenticated per-run host broker; shell and Git jobs receive neither the broker key nor a socket grant. The broker enforces network.maximumOrigins before DNS, while trust, task authority, data-flow, and ask/allow decisions remain in the protected host runtime. The primary Node child inherits CPU 600 seconds, address space 20 GiB, RLIMIT_NPROC 256, file size 256 MiB, open files 4096 and core size 0 from the trusted prlimit wrapper; non-help CLI runs also enter a transient systemd user scope when inherited cgroup limits are absent or too broad, applying CPUQuota=400%, MemoryMax=20 GiB, MemorySwapMax=0 and TasksMax=256. On this host user@1004.service has Delegate=yes, and the direct cgroup values plus process-tree enforcement probes are recorded in [G0 resource report](../g0-runtime-resource-limits-development-20261019.md#follow-up-delegated-user-manager-probe). /tmp remains without a per-run disk quota. This controlled same-machine development replay does not establish complete production isolation. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
