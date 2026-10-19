# Clean Deployment Development Rehearsal 22

Status: `passed` for a same-host clean-directory development replay only. `competitionAcceptancePassed=false`; all G0-G5 remain open and complete acceptance remains 0/5.

The rehearsal archived `main` commit `603eedb5615a02c175cb13bc8616d373fdcb5457` into a new temporary directory. The archive SHA-256 is `2265f6fbd8960b74b41b750e046afcf8eb5adfcded2745c9b8359a4dea263099`. Before and after execution, all 133 source inputs matched [verification 152221Z](../verification-development-20261019T152221Z.json) exactly; its SHA-256 is recorded in [input.json](input.json).

Frozen installation used a new pnpm store: 565 packages downloaded, 0 reused. Type checking, native helper compilation, 363/363 serial tests, build, all 26 compiled module imports and `pnpm start --help` passed. The CLI help output reported partial Landlock enforcement on this host.

The exact test result, module list and scope limits are in [results.json](results.json). This replay shares the development host and system tools. It did not start a production profile, make real-model evaluation requests or record human approvals. It is not evidence of complete production isolation, a new-machine deployment or competition acceptance.

Commands run from the extracted source directory:

```sh
pnpm install --frozen-lockfile --store-dir=/tmp/ncc-clean-deployment-development-20261019-22.ZW2uuW/pnpm-store
pnpm run typecheck
pnpm run pretest
pnpm exec tsx --test --test-concurrency=1 tests/*.test.ts
pnpm run build
node --input-type=module -e '<dynamic import of the 26 paths listed in results.json>'
pnpm start --help
```
