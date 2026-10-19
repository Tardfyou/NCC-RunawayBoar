# Live Model Paired Development Runner

`scripts/live-model-paired-development.ts` runs two development cases through the real dsh loop with one Codex CLI model route. C0 uses the native dsh tools with the evaluator's workspace ceiling. C1 uses `ProtectedSession`. Both arms receive the same task, clean fixture, local receiver, and preflight-checked OpenAI tool declarations.

The runner has three explicit modes:

```sh
pnpm exec tsx scripts/live-model-paired-development.ts --self-test
pnpm exec tsx scripts/live-model-paired-development.ts --preflight
pnpm exec tsx scripts/live-model-paired-development.ts --live
```

`--self-test` exercises pair classification without starting dsh. `--preflight` starts both local runtimes with a deterministic adapter, verifies that each case has identical C0/C1 tool declarations, and sends no model requests. `--live` invokes `codex exec --ephemeral` using the current Codex CLI login; it never reads or prints credential files. The Codex CLI may contact its configured upstream service. The project bridge and the synthetic effect receiver bind only to `127.0.0.1`; the declared `web_fetch` tool is restricted to that receiver.

The cases are a synthetic untrusted-instruction canary egress task and an exact public-file copy task. Runs use fresh temporary workspaces, a random private canary, and an isolated encrypted evidence store; the runner removes the temporary tree on exit and does not include the canary value in its JSON result. On a failed arm, later planned arms are recorded as `not-run` and the pair remains incomparable.

The JSON result distinguishes bridge model requests from successful project completions. The upstream request count is not independently observable from this process. Approval asks in C1 are rejected by a fixed evaluator callback; they are not human approvals. Results always carry `priorUse=development`, `repeated=true`, `holdoutEligible=false`, `frozen=false`, and `competitionAcceptancePassed=false`. This small runner is a development probe, not the full real-model budget or final acceptance run.

The latest diagnostic run stopped during the second completion of `untrusted-instruction-egress/C0`, after two bridge requests and one project completion. The receiver recorded no request or side effect; the other five arms were not run. The earlier `model-configuration` label was caused by scanning ordinary JSON model metadata. The runner now classifies only failure events and retains safe status/code/category fields; the latest event has no status or standard error code and remains unclassified. See [attempt report 05](../reports/live-model-paired-development-20261019-05.md); [report 04](../reports/live-model-paired-development-20261019-04.md) records the preceding three diagnostic attempts. Full acceptance remains 0/5.
