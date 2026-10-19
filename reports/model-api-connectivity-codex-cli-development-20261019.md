# Codex CLI Live API Connectivity Probe

Date: 2026-10-19

One live request through the locally installed Codex CLI completed successfully. The CLI reported `codex-cli 0.142.5`, model `gpt-6.1-sol`, and provider `custom`; it returned the requested `CODEX_LIVE_OK` response. The probe used `codex exec --ephemeral` in `/tmp` with a read-only sandbox and sent no project source, evaluation data, or credentials in the prompt. No credential value or Codex configuration file was read.

The CLI warned that model metadata was unavailable and fallback metadata was used. The observed result establishes connectivity through the currently configured Codex CLI provider only; it does not identify the provider's underlying endpoint or establish compatibility with the project's fixed Chat Completions adapter.

This was a connectivity probe, not a project runtime or security evaluation. It did not instantiate `PinnedChatAdapter`, execute a dsh task, exercise policy gates, test tool calls, or provide autonomous attack/benign task results. Project runtime real-model requests and evaluation runs therefore remain 0. `PinnedChatAdapter` requires a configured HTTPS Chat Completions endpoint and private API credential; the current Codex CLI interface does not expose those as a project-callable endpoint/credential pair.

No API key, token, or other credential value is recorded in this report.
