# B 开发包的主干集成验证

日期：2026-10-21（北京时间；运行记录使用 UTC）。B 独立开发交付之后，提交 `7efd1621223de2ac33959e61c5d612569db73343` 合入主干 `63d7e49`，保留 A 的运行时、原生 dsh、观测台和 D 的评测配置。原始 B 代码/评测/文档已分别保存在 `c5360a8`、`9dda6d8`、`b9c03a2`。

共享 Codex 桥继续接受显式运行配置，并为既有五参数调用提供原默认模型；本地 CLI 回归核对两条调用方式，不发送远端请求。审批提示、委派参数展示与新版 Git 行为均保留主干实现。代码冲突与文档冲突已解决，旧 A/D/B 报告保留自身结果。

[结构化记录](verification-person-b-pr-integration-20261020.json)绑定 242 项执行/测试/配置输入及每条命令、日志摘要，检查前后源码稳定：

| 检查 | 结果 |
| --- | --- |
| 锁文件安装、类型检查、native helper、生产构建 | 通过 |
| 全部 TypeScript 测试 | 520/520，无失败或跳过 |
| 归档工具测试 | 12/12 |
| 观测台演示与真实 Chromium 交互 | 通过 |
| 策略矩阵 | 16 对 / 32 次，15/15 显式分支，error/not-run 均为 0 |
| 真实摄入 CLI | 78/78，39 攻击 / 39 合法，146 次本地脚本适配器请求 |
| 构建模块导入、CLI help、PR 差异空白检查 | 通过 |

运行命令为 `pnpm a:verify`，再运行 `pnpm eval:ingress -- --output <new-directory> --retain-artifacts` 和构建模块导入。本次实际 `a:verify` 输出另存于 B 集成记录，主干原 `reports/verification-a-runtime.json` 按原字节保留。原始日志、入口文件和加密证据在结构化记录给出的 `.runtime/` 目录，未加入 Git。

本机 strict 预检退出 2，`strictEnvironmentReady=false`；历史 VM 记录的源码与本次集成不匹配，`strictTargetVerified=false`。这两项与开发检查分别记录，本次没有重新执行目标 VM。

本次集成没有远端模型请求或真人审批。原始 30 进程 / 66 桥接请求的模型结果只属于 [B 独立开发交付](person-b-development-completion-20261020.md)：正常三路径两臂 6/6，三组攻击因 C0 无目标效果保持 inconclusive。该结果不回填为集成版本的模型验收，全部开发输入已暴露，正式冻结和完整项目验收继续开放。

接口和交接入口见 [B 开发包说明](../docs/person-b-development.md) 与 [B 进度](../docs/person-b-progress.md)。
