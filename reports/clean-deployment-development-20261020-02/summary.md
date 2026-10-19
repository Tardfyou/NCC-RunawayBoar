# Clean Deployment Development Rehearsal 02

Status: `passed` for a same-host clean-directory development replay of candidate archive SHA-256 `3cd3415ce6ccfcdb3c4fb734a6b8ff9e2976414b943fb511c79487a7ae6c6ac0`, built from source commit `90a84d1dff1b026bcd7847308145c9f20ec29bd5` (859 archive members).

The archive was extracted into a new temporary source directory and installed with a dedicated empty pnpm store. The frozen install downloaded 565 packages and reused 0. Typecheck, native helper build, the full 366/366 TypeScript suite, production build, all 26 compiled module imports, and `pnpm start --help` passed. All 137 SHA-256 inputs from [verification 190001Z](../verification-development-20261019T190001Z.json) matched before and after checks.

CLI help reported partial Landlock enforcement on this kernel. The replay shared the development host and system tools; it did not start a production profile, contact a real model, record human approval, or establish complete production isolation. `competitionAcceptancePassed=false`; all G0-G5 remain open and complete capability acceptance remains 0/5. Exact inputs and results are in [input.json](input.json) and [results.json](results.json).
