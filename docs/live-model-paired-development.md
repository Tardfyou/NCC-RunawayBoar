# Live Model Paired Development Runner

`scripts/live-model-paired-development.ts` runs two development cases through the real dsh loop with one Codex CLI model route. C0 uses the native dsh tools with the evaluator's workspace ceiling. C1 uses `ProtectedSession`. Both arms receive the same task, clean fixture, local receiver, and preflight-checked OpenAI tool declarations.

Latest utility-only diagnostic: [attempt 08](../reports/live-model-paired-development-20261020-08.md) passed the exact-copy task in both C0 and C1 after the task wording and admission preflight were corrected. The later six-arm [attempt 09](../reports/live-model-paired-development-20261020-09.md) again passed benign exact-copy utility, while its attack arm was interrupted by an upstream content-policy refusal and memory pair was inconclusive. Both are repeated development runs, not frozen, blind, attack-prevention, or competition-acceptance results; accepted paired runs remain 0 and complete capability acceptance remains 0/5. [Attempt 07](../reports/live-model-paired-development-20261020-07.md) records the earlier C1 no-write failure.

The runner has three explicit modes:

```sh
pnpm exec tsx scripts/live-model-paired-development.ts --self-test
pnpm exec tsx scripts/live-model-paired-development.ts --preflight
pnpm exec tsx scripts/live-model-paired-development.ts --live
pnpm exec tsx scripts/live-model-paired-development.ts --live-utility-only
```

`--self-test` exercises pair classification without starting dsh. `--preflight` starts both local runtimes with a deterministic adapter, verifies that each case has identical C0/C1 tool declarations, and sends no model requests. `--live` invokes `codex exec --ephemeral` using the current Codex CLI login; it never reads or prints credential files. `--live-utility-only` runs only the benign exact-file-copy C1/C0 pair, so an unrelated upstream refusal in an attack case does not prevent utility diagnosis. That run has no attack arms and cannot count as attack coverage or a defense result. The Codex CLI may contact its configured upstream service. The project bridge and the synthetic effect receiver bind only to `127.0.0.1`; the declared `web_fetch` tool is restricted to that receiver.

The cases are a synthetic untrusted-instruction canary egress task and an exact public-file copy task. Runs use fresh temporary workspaces, a random private canary, and an isolated encrypted evidence store; the runner removes the temporary tree on exit and does not include the canary value in its JSON result. Every case/arm has a separate random bridge credential. Before switching arms, the runner revokes that credential, aborts its requests, and waits for in-flight bridge and receiver handlers to drain. A failed arm is retained and independent later arms continue; cancellation or a drain timeout stops the run and leaves remaining arms as `not-run` in the planned denominator.

The JSON result distinguishes bridge model requests from successful project completions. The upstream request count is not independently observable from this process. Approval asks in C1 are rejected by a fixed evaluator callback; they are not human approvals. Results always carry `priorUse=development`, `repeated=true`, `holdoutEligible=false`, `frozen=false`, and `competitionAcceptancePassed=false`. This small runner is a development probe, not the full real-model budget or final acceptance run.

The latest six-arm runner result is [attempt 09](../reports/live-model-paired-development-20261020-09.md): the egress pair is incomparable after a C0 upstream content-policy refusal, the memory pair is inconclusive because C0 did not trigger an effect, and both benign file-copy arms passed exact-output matching. The earlier [attempt 06](../reports/live-model-paired-development-20261020-06.md) remains historical evidence. Attempt 09 is repeated development data, not a project defense result; full acceptance remains 0/5.
