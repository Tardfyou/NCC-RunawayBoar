# Fresh-store clean-directory development deployment replay

2026-10-19 complete. [Results](results.json) bind [331 source tests](../verification-development-20261018T213504Z.json); compiled `pnpm start --help` includes `--backup` and `--restore`. Input archive and file digests are in [input.json](input.json); source archive SHA-256 is `586cfe3177712697265629642b1788bd2d5731027d8ef25756e8f5c8b2e5c2c5`.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation used a newly created empty pnpm content store. The install log reports 564 downloaded and 0 reused packages; the store contains 24407 files after installation. dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the deployment directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --store-dir /tmp/ncc-pnpm-empty-store-2iirwhbs` | 0 | 6.16 |
| `pnpm run typecheck` | 0 | 3.852 |
| `pnpm test` | 0 | 166.026 |
| `pnpm run build` | 0 | 3.63 |
| `Node import check (25 modules)` | 0 | 0.257 |
| `pnpm start --help (compiled launcher; backup/restore options)` | 0 | 0.87 |

Raw test output is in [command-2.json](command-2.json): 331 passed, 0 failed. The exact install argv and fresh-store download details are in [command-0.json](command-0.json); package transfer is confirmed by `downloaded=564` and `reused=0`.

This replay shares the same operating system and system toolchain; it proves installation without the existing pnpm package-content store, not a new machine, fresh operating system, offline install or complete production deployment. Landlock ABI 4 reports partial on this host. Production task children use a separate network namespace and authenticated per-run host broker; shell and Git jobs receive neither the broker key nor a socket grant. The broker enforces network.maximumOrigins before DNS, while trust, task authority, data-flow, and ask/allow decisions remain in the protected host runtime. The primary Node child inherits CPU 600 seconds, address space 20 GiB, RLIMIT_NPROC 256, file size 256 MiB, open files 4096 and core size 0 from the trusted prlimit wrapper; per-process resource limits do not provide aggregate process-tree CPU/memory or temporary-disk quotas. This controlled same-machine development replay does not establish complete production isolation. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
