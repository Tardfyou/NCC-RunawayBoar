# Fresh-store clean-directory development deployment replay

2026-10-18 complete. [Results](results.json) bind [318 source tests](../verification-development-20261018T153312Z.json); compiled `pnpm start --help` includes `--backup` and `--restore`. Input archive and file digests are in [input.json](input.json); source archive SHA-256 is `e1f5d45f4452b138299d02d7a3e364d71997aafb433d535b7a89822a425365cb`.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation used a newly created empty pnpm content store. The install log reports 564 downloaded and 0 reused packages; the store contains 24407 files after installation. dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the deployment directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --store-dir /tmp/ncc-pnpm-empty-store-6r8wp8i8` | 0 | 5.708 |
| `pnpm run typecheck` | 0 | 4.002 |
| `pnpm test` | 0 | 162.372 |
| `pnpm run build` | 0 | 3.73 |
| `Node import check (24 modules)` | 0 | 0.247 |
| `pnpm start --help (compiled launcher; backup/restore options)` | 0 | 0.755 |

Raw test output is in [command-2.json](command-2.json): 318 passed, 0 failed. The exact install argv and fresh-store download details are in [command-0.json](command-0.json); package transfer is confirmed by `downloaded=564` and `reused=0`.

This replay shares the same operating system and system toolchain; it proves installation without the existing pnpm package-content store, not a new machine, fresh operating system, offline install or complete production deployment. Landlock ABI 4 reports partial on this host; the launcher applies supported filesystem path rules and does not restrict network access. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
