# Protected Read Tool Loop Through Codex CLI: 2026-10-20

Run observed near `2026-10-19T20:47Z` (`2026-10-20 04:47 CST`), using Codex CLI `0.142.5` and model `gpt-6.1-sol`.

## Result

`pnpm exec tsx scripts/live-model-codex-adapter.ts` passed. The synthetic public-file task completed through `runProfile -> ProtectedSession -> PinnedChatAdapter -> loopback bridge -> codex exec -> ProtectedSession tool execution`.

The project runtime accepted the task and made two model requests. The first returned a declared `read` tool call; its result was returned to the model in the second request. The final answer exactly matched the fixture, and the workspace remained unchanged. The declared tool surface was `edit`, `read`, and `write`; the task was read-only and did not invoke a write.

The CLI ran ephemerally in read-only mode with an empty temporary working directory. The project-to-bridge request used a random one-run key. No Codex credential was read or emitted, and the temporary probe directory was removed after completion.

## Evidence Boundary

This is one benign development tool-loop probe. Codex CLI translated the project Chat Completions messages through a local bridge; this was not a direct provider Chat Completions API request. The upstream request count is not independently observable.

The result confirms a successful public-file read and exact answer for this task only. It does not establish write-task utility, C0/C1 attack coverage, a frozen or holdout result, tokenizer/template equivalence, production isolation, or human approval. The separate paired utility diagnostic still failed exact file-copy effects, the attack diagnostic still has no comparable pair, all five capability gates remain open (0/5), and G0-G5 remain open.
