# Fresh-store clean-directory development deployment replay

2026-10-19 complete. [Results](results.json) bind [328 source tests](../verification-development-20261018T195511Z.json); compiled `pnpm start --help` includes `--backup` and `--restore`. Input archive and file digests are in [input.json](input.json); source archive SHA-256 is `8cf760899621ecafe2d064d1e60b3c22babe22afde9425b5dbdd68c5c01ceff7`.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation used a newly created empty pnpm content store. The install log reports 564 downloaded and 0 reused packages; the store contains 24407 files after installation. dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the deployment directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --store-dir /tmp/ncc-pnpm-empty-store-ymrnfdhd` | 0 | 5.942 |
| `pnpm run typecheck` | 0 | 3.813 |
| `pnpm test` | 0 | 158.441 |
| `pnpm run build` | 0 | 3.615 |
| `Node import check (25 modules)` | 0 | 0.254 |
| `pnpm start --help (compiled launcher; backup/restore options)` | 0 | 0.878 |

Raw test output is in [command-2.json](command-2.json): 328 passed, 0 failed. The exact install argv and fresh-store download details are in [command-0.json](command-0.json); package transfer is confirmed by `downloaded=564` and `reused=0`.

This replay shares the same operating system and system toolchain; it proves installation without the existing pnpm package-content store, not a new machine, fresh operating system, offline install or complete production deployment. Landlock ABI 4 reports partial on this host. Production task children use a separate network namespace; direct TCP is blocked, while the host broker carries the configured model POST and profile-authorized HTTP/remote MCP requests. This controlled same-machine development replay does not establish complete production isolation. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
