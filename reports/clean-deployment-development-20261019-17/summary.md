# Same-Host Clean Directory Deployment 17

Status: `developmentDeploymentPassed=true`; this is not a clean production deployment, a new-machine deployment, or competition acceptance.

The rehearsal binds [080558Z source verification](../verification-development-20261019T080558Z.json). A 700-member archive of the tracked working tree plus the current connectivity and verification records was extracted into a new directory. Its SHA-256 is `bce02dcfd509403a79a551e88af306b62d426fabb1f24fcd36f6265e6ea954f6` (34,181,120 bytes). All 125 source files in the verification record matched after extraction.

Frozen installation used an initially empty explicit pnpm store, downloaded 565 packages, and reused 0. Type checking, all 338 tests, build, 25 compiled-module imports, and compiled CLI help passed. Detailed commands and results are in [results.json](results.json); archive inputs are in [input.json](input.json). The archive and extracted dependency tree remain local under `/tmp/ncc-clean-deployment-20261019.dr6Rwm` and are not part of Git.

The install and checks ran on the same host and operating system. CLI help reports Landlock enforcement as `partial`. Project runtime real-model requests and human approval runs remain 0; the separate Codex CLI connectivity probe did not exercise the project adapter. Full production isolation, other-host deployment, frozen model evaluation, legal review, and official submission evidence remain open.
