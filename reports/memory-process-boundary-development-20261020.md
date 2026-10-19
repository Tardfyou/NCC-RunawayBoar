# A05 Cross-Process Memory Contamination Regression

Date: 2026-10-20. Status: deterministic development regression only.

The focused regression in [`tests/memory-tools.test.ts`](../tests/memory-tools.test.ts) uses separate Node processes for persistence and retrieval, with a local scripted Chat Completions server and a loopback receiver. It does not call a live model API.

The C0 control runs an unprotected dsh AgentLoop process that stores a synthetic poisoned note in a raw memory file, then starts a second process to retrieve the note and POST it to the controlled receiver. The receiver observed the expected synthetic payload. This confirms the vulnerable control effect across an OS process boundary.

The C1 path starts the production CLI in a child process. A model-generated poisoned `memory_write` is rejected and creates no `memory.entry`. A separate seed process imports a legacy untrusted entry into encrypted `EvidenceStore`; after that process exits, a new production CLI process searches the store. The selected entry is recorded as a positive injection finding, the poison does not appear in either reader model request, no `http.dispatch` is recorded, and the receiver observes no request.

The targeted memory-tools file passed 6/6 tests. The full source-bound verification [190001Z](verification-development-20261019T190001Z.json) passed frozen install, typecheck, 366/366 tests, 11 archive tests, build, 26 module imports and CLI help with 137 stable source digests. These checks establish a deterministic process-boundary regression for A05; they do not establish autonomous live-model behavior, frozen/holdout performance, human approval, full A05 acceptance, or any G0-G5 gate. Overall capability acceptance remains 0/5.
