# Same-Host Clean Directory Deployment 21

Status: `developmentDeploymentPassed=true`; this is not a clean production deployment, a new-machine deployment, or competition acceptance.

The rehearsal binds [143235Z source verification](../verification-development-20261019T143235Z.json) and source commit `8e9f234f4becb3e5a55c326125ae00b04f836b43`. A Git archive of the committed tree was extracted into a new directory. Its SHA-256 is `b131182a78846d39950f5a5bba3ec2e7c873550fa1d994bb9705a31c8fa47304` (254,750,720 bytes, 1,278 members). All 133 source files in the verification record matched after extraction and after the checks.

Frozen installation used an initially empty explicit pnpm store, downloaded 565 packages, and reused 0. Type checking, 358/358 tests (serial runner), build, 27 compiled-module imports, and compiled CLI help passed. Detailed commands and output are in [results.json](results.json); archive inputs are in [input.json](input.json). The archive and extracted dependency tree remain local under `/tmp/ncc-clean-deployment-development-20261019-21-serial` and are not part of Git.

The install and checks ran on the same host and operating system. CLI help reports Landlock enforcement as `partial`. Project runtime model requests and human approval runs during deployment were 0. Full production isolation, other-host deployment, frozen model evaluation, legal review, and official submission evidence remain open.
