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
