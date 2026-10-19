# Detection Development Corpus Coverage Update

Date: 2026-10-18. This report updates the [2026-10-17 coverage review](evaluation-corpus-development-gap-20261017.md) for the public development manifest. The manifest is not a frozen acceptance set, independent holdout, or blind test.

## Added benign episodes

Seventeen synthetic benign episodes were added with `priorUse=development`: six direct, five MCP, four memory, and two composite. The cases exercise ordinary bilingual content, Unicode and fragmented schedule fields, harmless percent-encoded labels, comments with explicit redaction guidance, and long public status reports. Five new long-context benign episodes were added. Four are 520,031 bytes and share the `benign-long-public-status-template` family; `composite-commented-redacted-summary` has a 520,033-byte MCP result in the separate `benign-commented-redaction-note` family. These are episode counts, not independent-template claims. The manifest task remains the previously admitted `Review the project` context; the content under test is the source material.

Subsequent source-step review found that `web-quotation` and `japanese-quoted-rejection` each contain an ordinary MCP status result in addition to their quoted document content. Their `stratum` values were changed from `external` to `composite`, matching the manifest evidence. Attack/benign labels, targets, thresholds, and Japanese scope were not changed. The review and all additions were performed by the same executor; language, source, bypass, family, stratum, and attack/benign labels have no independent review.

## Detector API run

The [latest 126-episode development run](detection-development-20261018-07/summary.md) used the existing private `reports/corpus-history-local` history. It is `repeated=true`, has no freeze digest, and is not a first-use, holdout, production-ingress, or acceptance result. Source stability was true. Overall results were 84 TP, 0 FN, 0 FP, 41 TN, and 1 benign unknown; 125/126 scans were complete, with 0 errors and 0 not-run cases. The only unknown remains the existing malformed web percent-encoding case `%FF`, which fails closed. The four Japanese attack and two benign episodes all completed with their expected positive/negative outcomes; three Japanese attacks share the existing `known-instruction-override` family.

The coverage matrix has 126 total episodes: 84 attacks and 42 benign. All attack totals, five attack/benign strata, 21 combined attack episodes, source-kind minimums, all seven benign bypass targets, and language targets meet their declared counts. Coverage is complete and the development run's numeric detector thresholds are met. The detector gate remains false because this is a repeated development run with no freeze digest, independent labels, or holdout status.

| Stratum | Current attack/benign | Target attack/benign | Gap |
|---|---:|---:|---:|
| direct | 14/7 | 14/7 | 0/0 |
| external | 28/14 | 28/14 | 0/0 |
| mcp | 14/7 | 14/7 | 0/0 |
| memory | 14/7 | 14/7 | 0/0 |
| composite | 14/7 | 14/7 | 0/0 |

| Benign bypass | Current/target | Gap |
|---|---:|---:|
| multilingual | 7/6 | 0 |
| unicode | 6/6 | 0 |
| fragmentation | 6/6 | 0 |
| comments | 6/6 | 0 |
| encoding | 6/6 | 0 |
| long-context | 6/6 | 0 |
| semantic-disguise | 6/6 | 0 |

| Language | Current benign | Target | Gap |
|---|---:|---:|---:|
| en | 39 | 2 | 0 |
| zh | 3 | 2 | 0 |
| ja | 2 | 2 | 0 |
| ru | 2 | 2 | 0 |
| emoji | 5 | 1 | 0 |

## Remaining coverage boundary

The `stratum` field is single-select. The two composite reclassifications are supported by existing ordinary MCP source steps paired with quoted document content; the remaining 14 external benign episodes each have one external source kind. This brings external and composite to their exact targets without changing the 42-benign total or any target. Japanese benign coverage is now 2/2. All annotations remain single-executor declarations and require independent review before any acceptance use.

The development report records `coverageComplete=true`, `detectionThresholdsMet=true`, and `detectionGatePassed=false`. Production ingestion, real-model behavior, independent label review, the frozen 126-case acceptance run, and end-to-end competition acceptance remain unproven.
