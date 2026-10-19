# Same-Host Clean Directory Deployment 19

Status: `developmentDeploymentPassed=true`; this is not a clean production deployment, a new-machine deployment, or competition acceptance.

The rehearsal binds [123058Z source verification](../verification-development-20261019T123058Z.json) and source commit `2e48f84ee20fc3e555f0d5a9f89880d28af283e8`. A Git archive of the committed tree was extracted into a new directory. Its SHA-256 is `dc2a3e7a5c4ed4a03c5e16c01869080dec55a355d5f7ee0476cf6f3fda1343b3` (229,120,000 bytes, 1,237 members). All 129 source files in the verification record matched after extraction.

Frozen installation used an initially empty explicit pnpm store, downloaded 565 packages, and reused 0. Type checking, all 348 tests, build, 26 compiled-module imports, and compiled CLI help passed. Detailed commands and results are in [results.json](results.json); archive inputs are in [input.json](input.json). The archive and extracted dependency tree remain local under `/tmp/ncc-clean-deployment-development-20261019-19` and are not part of Git.

The install and checks ran on the same host and operating system. CLI help reports Landlock enforcement as `partial`. Project runtime model requests and human approval runs during deployment were 0. Full production isolation, other-host deployment, frozen model evaluation, legal review, and official submission evidence remain open.
