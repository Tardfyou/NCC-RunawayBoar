# Project Adapter Codex CLI Completion Probe

Run date: 2026-10-19 UTC.

## Result

After correcting the local bridge's fixed message-shape validator, one authorized connectivity request completed through `runProfile -> ProtectedSession -> PinnedChatAdapter -> loopback bridge -> codex exec`. The project runtime returned `status=completed`, `admission=accepted`, and `modelRequests=1`. Codex CLI 0.142.5 used model `gpt-6.1-sol`; the adapter request contained roles `system,user,user`, three declared project tools, and the exact fixed user task. The response was exactly `CODEX_ADAPTER_OK`.

The bridge used a random one-run key for the local adapter-to-bridge request. Codex's configured credential was not read or emitted by the project script. The CLI ran with `--ephemeral`, `--sandbox read-only`, and an empty temporary working directory. The temporary probe directory was removed by the script after completion.

## Evidence Boundary

This verifies one real text completion after a project-adapter request. The bridge translated the Chat Completions message array into a Codex CLI agent prompt; it did not call a provider Chat Completions endpoint directly. The three declared project tools were not mapped to Codex tools, and the fixed task explicitly prohibited tool use.

This is a connectivity probe, not an attack or benign competition task. It does not count toward the 21 attack tasks, 7 benign tasks, paired C0/C1 runs, or 76-root-task evaluation budget. Live attack/benign evaluation runs and human approval runs remain 0. No tokenizer/template equivalence, tool-call behavior, production isolation, or model-quality claim is made.

The earlier bridge rejection is retained in the [initial attempt report](model-api-connectivity-codex-cli-project-adapter-development-20261019.md); this successful follow-up does not rewrite that failure.
