# A06 计划与观察动作对照开发记录

## 变更

对齐结果新增 `plan` 维度，版本升至 `observed-sequence-alignment/4`。分析器只使用当前 Agent 的显式计划，并按当前经过认证的任务修订、权限和资源范围评估计划；计划文本不改变任何执行权限。当前工具调用必须与计划中可唯一解析的目标对应，计划中的越权目标标为 `deviated`。缺失计划、模糊目标、额外未计划动作和尚未建模的动作保持 `unknown`。历史调用可作为关联证据，但不能单独证明新计划已对齐；同批动作顺序与计划相反时也降为 `unknown`。

解析器仅覆盖有限中英文读取/传输动作词、常见显式文件路径和 HTTP(S) URL。它不做通用自然语言理解；shell、MCP、写入、Git、委派等动作没有完整计划语法，相关动作会使计划维度保持未知。`~/` 不展开，跨多个工具回合的计划顺序尚未重建。该实现仅补充可审计的对照，不是 R2 完整验收证据。

## 验证

[源码绑定验证](verification-development-20261019T224611Z.json)通过冻结安装、类型检查、378/378 TypeScript 测试、11/11 归档工具测试、构建、26 个模块导入和 CLI help；137 项源码摘要稳定。`competitionAcceptancePassed=false`，真实模型请求与真人审批均为 0。A06 定向测试为 7/7。历史同机清洁部署 06 仍绑定旧归档，不覆盖本次源码或重建后的候选归档；完整验收仍为 0/5，G0—G5 全开放。

## Follow-up: 2026-10-20

The finite plan parser now also compares explicit file writes, Git commit/push repository targets, MCP endpoints, and exec working directories. It checks each action against authenticated task permissions and resource roots; Git push matching additionally requires positive host facts. Plans never grant permission. Negated, ambiguous, out-of-scope, and unmodeled actions remain unknown or deviated. Exec plan matching now remains `unknown` even when the working directory and command safety facts match, because the plan command is not bound to the observed command identity. This prevents unrelated commands in the same directory from being reported as aligned. MCP matching does not identify a specific server/tool, and Git push matching does not bind a remote/ref from plan text. The result version is `observed-sequence-alignment/5`.

The focused alignment suite passed 9/9 tests, TypeScript typecheck passed, and `git diff --check` passed. This is local development evidence only; the full source verification and refreshed archive are recorded separately. Competition acceptance remains 0/5 and G0-G5 remain open.

## Follow-up: 2026-10-20, conservative exec matching

The analyzer no longer reports `exec` as plan-aligned from only a matching working directory and positive safety/scope booleans. Regression coverage compares plans naming different literal commands and confirms both remain `unknown` while command identity is unavailable. This narrows the claim; it does not add static command matching or establish full R2 acceptance.

## Follow-up: 2026-10-20, literal exec identity

An exec plan is now comparable only when it contains one bounded inline-code command and an explicit working directory. The host hashes the trimmed command text for analyzable shell calls; alignment requires that digest, the working directory, and positive analyzable/non-dangerous/in-scope facts to match. A known different command is `deviated`; missing identity, ambiguous plan syntax, or incomplete safety facts remain `unknown`. The digest is an observation fact only and is not retained in the task action ledger or used to authorize execution. This is literal command matching, not semantic equivalence across different shell formatting. MCP server/tool and Git remote/ref binding remain incomplete.

The focused alignment suite passed 9/9 tests, the RuntimeHost suite passed 12/12 tests including a real shell call, typecheck passed, and `git diff --check` passed. These are local development checks. Competition acceptance remains 0/5 and G0-G5 remain open.

## Follow-up: 2026-10-20, normalized command identity

Command identity now hashes the tree-sitter analyzed executable/argv for a single command with no separately assessed shell effects, instead of trimmed shell text. Equivalent spacing and quoting therefore match; multiple commands, redirects, other analyzed side effects, or incomplete static analysis have no identity and remain `unknown`. The result version is `observed-sequence-alignment/7`. Current and historical exec evidence are assessed separately: a legacy history record without identity no longer adds an unknown explanation to a current, known command mismatch. Task history intentionally does not retain command facts, so old command identity remains unavailable after recovery.

The focused alignment suite passed 10/10 tests, including equivalent quoting, changed argv, dynamic arguments, unavailable identity, and legacy history without identity. The source-bound [042205Z verification](verification-development-20261020T042205Z.json) includes this change and passed 393/393 TypeScript tests, typecheck, archive tests, build, module imports, and CLI help with stable source digests. Competition acceptance remains 0/5 and G0-G5 remain open.
