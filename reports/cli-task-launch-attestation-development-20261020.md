# Protected CLI Task Launch Attestation

Status: local development hardening. Competition acceptance remains 0/5 and G0-G5 remain open.

The production launcher now starts the Bubblewrap supervisor for every task profile, registers the PID and start time of the direct Landlock task child, and waits for registration before leaving startup. Registration is accepted only from the supervisor's parent launcher and only for its direct child. The task CLI must contact that supervisor before loading the profile or initializing state. For every supervisor job, the supervisor checks `SO_PEERCRED` and verifies through `/proc` that the caller descends from the registered task process. An environment value alone cannot satisfy the attestation.

The task CLI also requires the private per-run network broker socket and key before entering `runProfile`; the production launcher already starts this broker for each task because model traffic uses the host broker. If supervisor startup or registration fails, the launcher terminates the task child and cleans up its run-owned broker and scratch resources.

The regression launches `src/cli.ts --config --task-file` directly without launcher metadata, then retries with copied supervisor hashes/socket path and broker values from an unrelated unregistered task. Both attempts are rejected before a model request and before the configured state directory is created. Two existing cross-process memory tests now use the production launcher so they continue exercising the supported path. The implementation and tests are in [supervisor.ts](../src/runtime/supervisor.ts), [production-bwrap.py](../scripts/production-bwrap.py), [production-launcher.ts](../src/production-launcher.ts), [cli.ts](../src/cli.ts), and [memory-tools.test.ts](../tests/memory-tools.test.ts).

Focused verification passed: memory-tools 7/7; profile, sandbox, and Git tests 36/36; Python syntax check; TypeScript typecheck; and `git diff --check`. The merged [042205Z source verification](verification-development-20261020T042205Z.json) passed 393/393 TypeScript tests, 11/11 archive tests, typecheck, build, 26 module imports, and CLI help with stable source digests.

This attestation establishes that a CLI task request came from the registered launcher child process tree. It does not establish an independent service identity, protect workspace ancestors from an arbitrary same-UID process, or close the demonstrated same-UID relocation race. The current development host still cannot prove G0/T20 production isolation.
