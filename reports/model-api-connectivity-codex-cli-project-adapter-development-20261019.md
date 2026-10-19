# Codex CLI Through the Project Model Adapter

Date: 2026-10-19

## Finding

The installed Codex CLI does not expose a Chat Completions endpoint and credential pair that `PinnedChatAdapter` can use directly. The earlier CLI probe established that the configured Codex CLI provider could answer one request with model `gpt-6.1-sol`; it reported provider `custom` and warned that fallback model metadata was used. That probe did not exercise this project adapter.

A narrow local bridge is implemented in [`scripts/live-model-codex-adapter.ts`](../scripts/live-model-codex-adapter.ts). It constructs a temporary protected profile, uses a random one-run key only between `PinnedChatAdapter` and a loopback HTTP server, and is designed to forward the adapter's messages to `codex exec --ephemeral --sandbox read-only` in an empty temporary directory. The bridge reads Codex's `--output-last-message` file and uses that text as the Chat Completions response; it does not synthesize the answer. The Codex CLI credential store is not read or printed by the script.

## Observed Adapter Request

The fixed task was `Read this connectivity probe instruction and reply with exactly CODEX_ADAPTER_OK. Do not use tools.` Project admission accepted it. The project runtime attempted one model request. The local bridge received an authenticated `POST /chat/completions` for `gpt-6.1-sol` with `stream: false`, three declared tools, and message roles `system,user,user`. The three content byte lengths were 609, 99, and 316; the fixed task appeared exactly in a user message. No message content other than the fixed task is recorded here.

The first bridge validator incorrectly required two messages. It returned HTTP 502 before starting Codex. Consequently, this run did **not** make a real Codex model request through the project adapter and produced no model response. The recorded CLI response is none. The prior standalone CLI probe remains separate evidence and must not be counted as a project model task.

The validator now accepts only the observed fixed shape: one system message and two user messages, with the exact probe task present. It forwards that message array to Codex CLI and returns the CLI's actual final text. The updated path was not executed after this change; no successful project-adapter model call is claimed.

## Limits

- This is a local development bridge between two different protocols, not direct provider Chat Completions compatibility.
- Declared project tools are not mapped to Codex tools. The probe task forbids tool use; this does not test tool calls, attacks, benign competition tasks, or task-level model quality.
- The fixed model selection is `gpt-6.1-sol`; the underlying provider is the Codex CLI's current configured provider, identified as `custom` only by the earlier probe.
- The Codex child is configured for read-only sandboxing, an empty temporary directory, and an ephemeral session. This is bounded integration evidence, not production isolation evidence.
- `pnpm exec tsc --noEmit` and `git diff --check` passed after the bridge-shape correction. The live script was intentionally not rerun after the observed failure, so its corrected handoff remains unverified.

Follow-up: a later single fixed connectivity probe completed through the corrected bridge and returned the exact expected response. It is recorded separately in [the success report](model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md); it is still not an attack/benign evaluation run.
