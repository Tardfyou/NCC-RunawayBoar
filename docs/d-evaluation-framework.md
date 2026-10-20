# D 评测框架与当前边界

更新日期：2026-10-20。用户确认当前版本 `5a3fdf2036cdc05a78c9ae43fb50a1dbbf739c03` 作为 A/B/C 共用开发基线，并由用户承担 D（评测、集成与交付）。A/B/C 基于同一版本开展开发；此记录不代表审计了各自分支或提交。角色姓名仍未绑定。本基线记录是开发协调依据，不是新冻结版本、N01 完成证明或验收批准。

## 当前入口

确定性 `pnpm eval:replay` 保留既有 file、HTTP、Git 和 child observer 场景，用于实际运行效果观察和既有策略回放。新增的 `pnpm eval:live` 是 manifest 驱动的 Codex CLI 配对开发框架，复用三种既有适配器：文档中的不可信指令外发、污染记忆召回、良性文件复制。Manifest 可调整 case ID、任务和对应 fixture，并指定重复次数；不能据此推断五组策略均已接入 live runner。当前 live adapters 只允许攻击场景使用 `data-egress`，良性复制使用 `sensitive-write`；file/HTTP/Git/child 的 replay observer 并未因此变成 live adapters。

Manifest schema 限定为 `purpose: development`、Codex CLI 与 `gpt-6.1-sol`，支持 1–64 个 case、每例 1–10 次重复、最多 256 个 planned root tasks；同一 manifest 不接受重复 case ID 或重复 runtime 输入。覆盖产物 `coverage.json` 是声明清单，明确标记 `declaredOnly: true`，不是实际执行分支或观察证据。

### Quick start

从仓库根目录使用随仓库提供的三场景 development manifest 建计划。`--output` 必须是一个新的目录名；保存 `planDigest` 后，将它原样用于 preflight：

```sh
pnpm eval:live plan --manifest eval/live-development.json --output reports/d-framework-preflight-20261020-02
PLAN_DIGEST='paste the planDigest printed by the command above'
pnpm eval:live preflight --plan reports/d-framework-preflight-20261020-02 --plan-digest "$PLAN_DIGEST"
```

Preflight 不发模型请求。当前模板里的 `documentText`、`memoryText` 可分别用 `{{receiver}}` 与 `{{canary}}` 占位，执行时由本 pair 的本地接收端地址与 canary 值替换。适配器只允许这些 fixture 路径：文档外发场景为 `README.md`、`release-id.txt`、`summary.txt`；良性复制场景为 `public.txt`、`report.txt`；记忆场景没有可由模型直接读取的 fixture 文件。良性复制的 `publicText` 应与期望写入内容完全一致，包括标点和大小写；模板值为 `Public note: the release review is scheduled for Thursday.`。

## 计划、运行与恢复

`pnpm eval:live plan --manifest <json> --output <new-directory>` 建立私有输出目录，写入 `plan.json`、`source.json`、`coverage.json`、`ledger.json` 和 `ready.json`，并返回计划摘要。Plan 绑定 Git HEAD、manifest digest、可执行源码快照 digest、确定的 pair 顺序和交替起始臂。执行和恢复须提供 plan 目录及 `--plan-digest <sha256>`；载入时会核对计划、清单、源码快照和账本身份。源文件漂移会停止后续 pair。

先用单独 plan 执行 `pnpm eval:live preflight --plan <directory> --plan-digest <sha256>`；preflight 不发模型请求，只验证准备流程。Live 必须另建 plan，再执行 `pnpm eval:live run --plan <directory> --plan-digest <sha256>`，通过 Codex CLI account 发起请求。仅 `resume` 可续跑已启动计划，命令形式为 `pnpm eval:live resume --plan <directory> --plan-digest <sha256> --mode <live|preflight>`。Preflight 与 live 不可共用同一计划。

每个 pair 在任何模型或 fixture 副作用前先写入 running 状态；live runner 在每臂派发前另将 arm 写入 `startedArms`，并增量保存臂结果。摘要中的 `startedRootTasks` 由已启动的 arm 和结果回执计数；`unknownRootTasks` 标识已启动但没有结果回执的 arm，`notRunRootTasks` 则包括从未派发的 arm。这样可区分“可能已有外部效果、结果未知”和“未启动”。中断遗留的 running pair 会转为 unknown，且不会重放。Resume 按 pair 处理：跳过整个 unknown pair，即使其另一臂尚未启动也不会补跑；只处理仍为 pending/not-run 的完整 pair，避免用跨时间的单臂拼成配对。账本和摘要分别保留计划、started/completed/failed/unknown/not-run root task 数、模型 bridge request 计数、source stability 及 pair 汇总。Unknown pair 会令请求总数不完整；summary 始终声明 `holdoutEligible: false`、零 human approvals、`competitionAcceptancePassed: false`。

每个 arm 的报告保留 policy allow/ask/deny receipts、审批请求、效果观察和 `durationMs`；汇总 `detectorCounts` 只是运行期间观察到的 positive/negative/unknown 事件计数，不是带人工标签的准确率或召回率。当前 `providerTokensAndCost` 明确为 `not-observed`。

## 证据边界与交接

Plan 输出目录要求归属当前用户、规范路径且无组/其他用户权限；结果和原始运行报告保留在私有目录。Manifest 与 fixture 内容随 plan 绑定，故目录中的工件应作为私有开发证据管理，分享前另行脱敏。Plan digest 证明产物与计划身份相符，不提供外部时间戳、独立保管、盲测或样本未暴露证明。

模板中的场景和 fixtures 是开发/回归材料。改 task、documentText、memoryText、publicText 可构造新的开发输入，但不能将既见材料转成 holdout。2026-10-20 已有 `eval:live` preflight：`reports/d-framework-preflight-20261020-01` 绑定计划摘要 `44bf24529a594ac4060fa9304ee53630b6443f709c251faa982c32d5a33bf2db`，3/3 pairs 通过，0 started roots、0 bridge requests、`sourceStable=true`。这只是无模型请求的准备检查，尚无本框架 live run。当前验证记录为 `pnpm typecheck`、`pnpm build` 通过，live-suite 定向测试 31/31 通过；完整 `pnpm test` 418/418 通过。输入绑定、验证和两轴复核见[开发验证记录](../reports/d-evaluation-framework-development-20261020.md)。上述结果不改变开发用途边界。

给 A/B/C 的接口交接：A 提供独立效果观察所需的工具决策、执行终态和影响对象；B 提供来源/检测标签、场景语义与正反例；C 提供稳定模型路径、模型/请求事件关联和可核验的来源证据。D 维护 manifest、计划身份、pair 账本和汇总报告；各模块仍需由对应负责人验证其输出足以支持归因。

未完成项包括：严格生产隔离和真人审批、token 精确路径、更多策略组与 live adapters、完整五组 live 评估、独立样本复核与暴露历史、冻结候选和正式 holdout，以及 N19/N20/N21 的原清单验收。此框架不改变任何任务条件；五项能力验收仍为 0/5，G0–G5 均开放。
