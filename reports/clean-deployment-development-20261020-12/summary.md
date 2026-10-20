# Clean Deployment Development 12

Status: passed a same-host clean-directory development rehearsal for the exact candidate archive SHA-256 `e35a6e1716b667d8cab81f662695d63fd73c7028d3f6a16f39cb256bf8362efd`, bound by `submission/2026-10-22/submission-archive-results.json` to source commit `a4828454cdb16ebaab6da079f218f0ea0ded5b71`. The extracted `PACKAGE-MANIFEST.json` records the same source commit. `competitionAcceptancePassed=false`.

The archive was extracted into a new temporary source directory, then installed with a dedicated store that was empty before installation. Frozen installation downloaded all 565 packages and reused 0. The full TypeScript suite passed 395/395 tests; submission archive tooling passed 12/12 tests; typecheck, production build, all 26 compiled-module imports, and compiled CLI `--help` passed. The package manifest contains 918 files; rebuilding from the extracted package checked every member's path, byte count, SHA-256 and mode, produced a 919-member archive, and reproduced the exact candidate SHA-256.

## Verification Checklist

- [x] Candidate archive SHA verified as `e35a6e1716b667d8cab81f662695d63fd73c7028d3f6a16f39cb256bf8362efd` against `submission-archive-results.json` and the archive bytes.
- [x] Source binding verified as `a4828454cdb16ebaab6da079f218f0ea0ded5b71` in both the archive results and extracted package manifest.
- [x] Fresh extraction completed from the exact candidate archive: 919 members extracted; the package manifest enumerates 918 payload files plus itself.
- [x] `pnpm install --frozen-lockfile --store-dir /tmp/ncc-clean-deployment-development-20261020-12/pnpm-store`: passed; 565 downloaded, 0 reused.
- [x] `pnpm test`: passed, 395/395, 0 failed, 0 skipped.
- [x] `python3 -B -m unittest discover -s tests -p test_submission_archive.py -v`: passed, 12/12.
- [x] `pnpm run typecheck`: passed.
- [x] `pnpm run build`: passed.
- [x] Import smoke check: all 26 compiled modules imported successfully.
- [x] `pnpm start --help`: exited 0 and printed CLI usage.
- [x] `python3 -B scripts/rebuild-submission-archive.py /tmp/ncc-clean-deployment-development-20261020-12/source /tmp/ncc-clean-deployment-development-20261020-12/rebuilt.tar.gz`: passed; all 918 manifest members validated, and the rebuilt 919-member archive SHA matched the candidate SHA exactly.

The CLI reported partial Landlock filesystem enforcement on this host. This is a same-machine development rehearsal; it does not establish full filesystem or network isolation, a production profile, deployment on a new host, live-model evaluation, human approval, or competition acceptance. It does not close the full G4 gate.

Raw command output is retained locally under `evidence/` alongside `input.json`. The repository's existing `.gitignore` excludes `reports/**/evidence/` and generated non-Markdown report data; this `summary.md` is the reviewable, trackable report. The archive bytes and project source were not modified by this rehearsal.
