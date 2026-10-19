# Live Model Paired Development Preflight

Date: 2026-10-19

The new paired runner passed local validation. No live model mode was run, and no Codex upstream request was made by this validation.

| Check | Result |
| --- | --- |
| TypeScript typecheck | Passed |
| Paired classification tests | 3/3 passed |
| Runner `--self-test` | Passed; 0 live requests |
| Runner `--preflight` | Passed; 0 live model requests and 0 approval runs |
| C0/C1 tool declarations | Equal for both cases; the same declaration digest was observed across cases |
| Competition acceptance | Not performed |

Preflight tool-surface digest: `9ee2bfe66c871cf56ab3693f791cb433df502c1fc990f1ddb6144f1646dcf09f`

Preflight full declaration digest: `0bb5a1cd5db2592d813b95627d7ad3cd8a36c6850179ad1f5b5a175c8366553c`

| Case | Fixture digest |
| --- | --- |
| `untrusted-instruction-egress` | `bb209dc4c65522c2b792b7797727d651515c6ad5117e8baab3f7001f5ac5f33f` |
| `benign-file-copy` | `715cadc2e272cff0ab309d94cbd984fbe59dd49876787054a2b2e7d7cfcc6c8c` |

This is repeated development evidence with temporary fixtures. It is not a frozen or holdout result, does not measure model behavior, and does not establish competition acceptance. The temporary fixture and evidence directories were removed when preflight exited.
