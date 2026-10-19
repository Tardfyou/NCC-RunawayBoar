# Latest source clean-directory development deployment replay

2026-10-18 complete. [Results](results.json) bind [309 source checks](../verification-development-20261018T090953Z.json), `developmentDeploymentPassed=true`; compiled `pnpm start --help` also ran. Input archive and file digests are in [input.json](input.json); source archive SHA-256 is `dab65720e96837b459bddcd76dab1d1544e0484907361d2fe3ff651dbb290677`.

The source was extracted into a new temporary directory. It began without `node_modules`, `dist`, `.runtime` or `.git`; frozen lockfile installation ran offline, and dsh, dsh-agent, tree-sitter and tree-sitter-bash resolved inside the new directory without using the original worktree `node_modules`. Source and extracted-copy digests remained stable.

| Command | Exit | Seconds |
|---|---:|---:|
| `pnpm install --frozen-lockfile --offline` | 0 | 1.359 |
| `pnpm run typecheck` | 0 | 3.855 |
| `pnpm test` | 0 | 184.187 |
| `pnpm run build` | 0 | 3.335 |
| `Node import check (24 modules)` | 0 | 0.248 |
| `pnpm start --help (compiled launcher)` | 0 | 0.685 |

Raw test output is in [command-2.json](command-2.json): 309 passed, 0 failed. Raw output for the six commands is saved in `command-0.json` through `command-5.json`.

This replay shares the same operating system, system tools, browser and existing pnpm content-addressed cache; installation did not access the network. It is not a new machine, fresh operating system or complete production deployment. Landlock ABI 4 reports partial on this host; the launcher applies supported filesystem path rules and does not restrict network access. Earlier probes observed unauthorized timestamp updates. Production CLI read-only proc authorization is limited to `/proc/self`; a regression confirms the restricted process can read its own status but cannot read the same-UID host test process `cmdline`. This is not complete process isolation. No live model request or human approval ran. `cleanProductionDeploymentAccepted`, `competitionAcceptancePassed` and `finalSubmissionBundle` are false.
