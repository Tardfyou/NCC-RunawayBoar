# D 评测框架改进验证

日期：2026-10-20。共同开发基线仍为用户确认的 `5a3fdf2036cdc05a78c9ae43fb50a1dbbf739c03`；本轮从 `6bac9559afe67e2e5fe40ca580e0f44a3c9204d2` 继续改进。操作、字段和边界见 [D 评测框架](../docs/d-evaluation-framework.md)，完整输入摘要和最终命令结果见 [验证 JSON](verification-d-framework-improvements-20261020.json)。

按约定顺序完成六项：

1. 开发门禁独立于执行终态。退出码 `0` 为开发通过或完整预检，`1` 为基础设施/预算/执行不完整，`2` 为完成执行但语义门禁失败；`check` 可无模型复算。
2. 导出 CLI 测试接口，子进程注入本地执行器，覆盖真实参数、退出码、SIGTERM、保守恢复与归档验证；生产命令没有测试旁路开关。
3. 自动生成逐案例 JSON/Markdown，包含两臂状态、效果、可比性、归因、工件路径和建议处理角色，并保留固定计划分母。角色提示不表示已确定根因。
4. 统一三种 scenario 的注册、默认配置和 fixture 白名单；manifest case ID 全链保留，scenario 决定适配行为，改名不能绕过重复输入检查。
5. 自动生成不可覆盖的版本回执；`verify` 核对字节摘要，并从 pair arm 回执复算、交叉核对账本和报告。历史复核不依赖原 checkout；恢复后的新快照使用新回执，旧回执无法验证改变后的内容。
6. 绑定模型、每臂请求与超时配置、全程请求/时长预算；未知 arm 保守计费，累计时长跨恢复保留。提供实际请求和时长分位数，token/费用明确未观测。

定向测试 **57/57** 通过，覆盖模型桥接、分类、配置/适配器、门禁、CLI 进程、预算、中断恢复与工件复核。类型检查、构建通过；最终稳定源码全量 `pnpm test` **444/444** 通过，失败/跳过/取消均为 0，耗时约 178 秒。定向测试已包含在全量中；此前源码仍变化期间的结果不作为本轮最终证明。

实际 CLI preflight 使用 `reports/d-framework-preflight-20261020-05/`：3/3 pair 完成，预定 6 个 live roots 均未启动，bridge 请求 0，源码稳定；`developmentGatePassed=null`。随后实际 CLI `check` 与 `verify` 均退出 0，回执验证一致。

- Plan digest：`a2fec84390b7b79babbce937eccaeb32c9f10ea27f918df4c114a743146aa8b4`
- Source digest：`82505d7b1afb3906eafd5e523cffc3f62eb282da91a6dbe9022c654d3c40c39f`
- Receipt digest：`c770963073e4f1d036aa0cbe924e9c6032624e7b31e55c59a9c88d076050e78b`

计划内 Git HEAD 记录本轮起点；验证对象由源码内容摘要绑定，提交不会改变这些内容。原始工件、密钥和数据库留在本地私有目录，提交仅包含说明和摘要记录。

## Standards

`gpt-6-luna` 独立复核：最终无可操作规范问题。另实测 64 字符 case ID、10 次重复可以生成合法 pair 路径并归档，撤回了早先的长度疑点。

## Spec

另一 `gpt-6-luna` 独立复核发现的六项工件语义缺口已修复：未完成行的现存 envelope、非法 mode、计划/manifest 分母、arm 命名与启动记录、envelope/ledger arms 一致性及状态/证据组合。补充回归同时拒绝 null/原始类型 envelope、非法路径、同步篡改报告和账本、错误回执摘要；unknown 始终保留，不由回执升级为完成。

最终遗留：Standards 0，Spec 0。Standards 无已知最高风险项；Spec 所列一致性问题均已修复并覆盖回归。

本轮未执行真实 provider 模型实验、真人批准、依赖重装、清洁部署或新候选归档。三种 live 适配器不等于五组策略完整覆盖；本地摘要只证明内部一致性和固定摘要下的完整性，不提供外部保管/时间锚。N19/N20/N21 仍按原条件验收，完整验收保持 0/5、G0—G5 开放。
