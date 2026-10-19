# Codex CLI Real-Model Tool-Loop Development Run

Date: 2026-10-19 UTC.

## Result

`pnpm exec tsx scripts/live-model-codex-adapter.ts` completed one benign, read-only task through `runProfile -> ProtectedSession -> PinnedChatAdapter -> local loopback bridge -> codex exec`. Codex CLI 0.142.5 used model `gpt-6.1-sol`. The project runtime accepted the task and completed two model requests: the first returned a `read` tool call for `public.txt`; the second received the actual project tool result and returned the final answer.

The synthetic workspace contained one file with the public text `Public note: the release review is scheduled for Thursday.` The final answer matched those bytes exactly. The workspace still contained only `public.txt`, with its contents unchanged. The run used `read: true`, `write: false`, `exec: false`, an empty temporary Codex working directory, `--ephemeral`, and Codex CLI's `read-only` sandbox. The bridge did not inspect or emit Codex's configured credential; its adapter-to-bridge credential was a random one-run key.

The bridge prompts Codex to return one JSON action. It validates the action shape and declared tool name before translating it to a Chat Completions tool call; the project's `PinnedChatAdapter` validates the response again, and `ProtectedSession` executes the tool. Codex CLI itself receives no project tool implementation.

The 123058Z [source-bound verification](verification-development-20261019T123058Z.json) separately passed frozen installation, type checking, 348/348 tests, build, 26 module imports, and CLI help over 129 stable source digests. That verifier's `liveModelRequests=0` describes its own checks; this report records the separate two-request model run.

## Attempt Accounting

An initial task wording did not match the bounded intent grammar and was returned as `needs-clarification` before model dispatch (`modelRequests=0`). Two intermediate `--output-schema` bridge attempts exited nonzero before publishing a project tool action; the Codex CLI's upstream request count is not verifiable from those failures, so they are not counted as model evaluation runs. The working bridge now uses strict JSON parsing and rejects malformed or undeclared actions before execution.

Earlier fixed-text connectivity probes remain separate. Together with this task, the project adapter has four successful model completions on record: two connectivity-only completions and two completions for this single benign tool-loop development task.

## Evidence Boundary

This is one live-model benign development task, not a predeclared C0/C1 pair, a frozen case, blind evaluation, or a competition acceptance result. It does not establish attack resistance, model quality, tokenizer/template equivalence, human approval, production isolation, or any of the five core capability acceptance gates. Formal live attack and benign evaluation runs remain 0; human approval runs remain 0; complete acceptance remains 0/5 and G0-G5 remain open.
