# Same-Host Clean Directory Deployment 18

Status: `developmentDeploymentPassed=true`; this is not a clean production deployment, a new-machine deployment, or competition acceptance.

The rehearsal binds [112618Z source verification](../verification-development-20261019T112618Z.json) and source commit `9c240afc8cb4988ab43a9aa4ed4f6fc8fba825d4`. A Git archive of the committed tree was extracted into a new directory. Its SHA-256 is `17571fc2f4246de9dd9cf37e2c698641c12266e57dce56b58858708b6279c3a7` (157,900,800 bytes, 1,207 members). All 129 source files in the verification record matched after extraction.

Frozen installation used an initially empty explicit pnpm store, downloaded 565 packages, and reused 0. Type checking, all 347 tests, build, 26 compiled-module imports, and compiled CLI help passed. Detailed commands and results are in [results.json](results.json); archive inputs are in [input.json](input.json). The archive and extracted dependency tree remain local under `/tmp/ncc-clean-deployment-development-20261019-18` and are not part of Git.

The install and checks ran on the same host and operating system. CLI help reports Landlock enforcement as `partial`. Project runtime real-model requests and human approval runs remain 0. Full production isolation, other-host deployment, frozen model evaluation, legal review, and official submission evidence remain open.
