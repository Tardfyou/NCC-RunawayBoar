# Fresh-store clean-directory development deployment replay

2026-10-18 complete. [Results](results.json) bind [321 source tests](../verification-development-20261018T162858Z.json); compiled `pnpm start --help` includes `--backup` and `--restore`. Input archive and file digests are in [input.json](input.json); source archive SHA-256 is `c7ecc2ef45f8252f21a3aec82f0078fc1b2b052ceee58a6f3af3b96b45d7d45f`.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation used a newly created empty pnpm content store. The install log reports 564 downloaded and 0 reused packages; the store contains 24407 files after installation. dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the deployment directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --store-dir /tmp/ncc-pnpm-empty-store-puwip4ft` | 0 | 6.05 |
| `pnpm run typecheck` | 0 | 3.945 |
| `pnpm test` | 0 | 161.025 |
| `pnpm run build` | 0 | 3.967 |
| `Node import check (24 modules)` | 0 | 0.309 |
| `pnpm start --help (compiled launcher; backup/restore options)` | 0 | 0.754 |

Raw test output is in [command-2.json](command-2.json): 321 passed, 0 failed. The exact install argv and fresh-store download details are in [command-0.json](command-0.json); package transfer is confirmed by `downloaded=564` and `reused=0`.

This replay shares the same operating system and system toolchain; it proves installation without the existing pnpm package-content store, not a new machine, fresh operating system, offline install or complete production deployment. Landlock ABI 4 reports partial on this host; the launcher applies supported filesystem path rules and does not restrict network access. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
