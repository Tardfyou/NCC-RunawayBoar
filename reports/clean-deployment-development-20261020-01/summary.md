# Clean Deployment Development Rehearsal 01

Status: `passed` for a same-host clean-directory development replay of candidate source commit `6e8b8601dd78e661dbe467789c5b37b7359d838a` only. The extracted archive SHA-256 was `c9cc08ca7e2be9a3d37e525db1e7b89e5290c031d7fe6daa47cc409d7d768970` (856 members).

The candidate archive was extracted into a new temporary source directory. A dedicated empty pnpm store installed 565 packages, with 0 reused. Typecheck, native helper build, the full 366/366 TypeScript suite, production build, all 26 compiled module imports and `pnpm start --help` passed. All 137 SHA-256 inputs from [verification 190001Z](../verification-development-20261019T190001Z.json) matched both before and after execution.

The CLI help reported partial Landlock enforcement on this kernel. This run shared the development host and system tools; it did not start a production profile, contact a real model, record human approval or establish complete production isolation. `competitionAcceptancePassed=false`; all G0-G5 remain open and complete capability acceptance remains 0/5. Exact inputs and results are in [input.json](input.json) and [results.json](results.json).
