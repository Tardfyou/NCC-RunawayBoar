# 人员 B：计划目标与历史对照开发验证

日期：2026-10-20。对应 N07，并补充 N06 修订归因。该包承接[文档入口](person-b-document-intent-development-20261020.md)和[三类记忆](person-b-memory-development-20261020.md)，源码仍位于 `feat/person-b-document-intent` 的工作树；不改变 N07 或 B 五项任务的完整验收状态。

## 实现与证据边界

`observed-sequence-alignment/9` 对 MCP 比较 endpoint、server ID、tool name，对 Git push 比较 canonical repository、remote、完整 refspec。宿主从已注册 MCP 描述及实际 GitPlan 生成事实；计划不能提供授权。只有 endpoint/仓库而没有精细身份时为 unknown，不将不同工具或 ref 判为一致。

`TaskLedger` 在现有 `task.action` 中保存 MCP 三项身份、Git remote/ref 与父动作/仓库/远端目录、既有发布批准事实、命令 argv 摘要/可分析/危险状态及任务范围，共 13 个可选事实字段。schema 只投影这些字段，不复制任意参数或 payload。任务版本及计划来源由宿主写入，终态沿用同 call/Agent/execution 的准入记录；计划记录自身的任务版本和历史起点。新增字节沿用累计预算，恢复重计后的 retainedBytes 相同。

跨轮比较只消费同 Agent、同任务版本、同计划且位于观察起点之后的 observed 记录。后续任务或计划修订不追认旧动作。明确顺序连接词的计划按已观察前缀判断；尚未调用的后续步骤没有执行成功结论，未结束或结果未知的前置调用保持顺序 unknown。普通 and 并列不授予先后顺序，重复目标无法唯一定位时为 unknown。

Git 子动作只有在宿主事实能绑定同次父 Git 动作、仓库范围或确切 remote directory，且父动作匹配计划和任务时，才作为该计划的附属效果。原动作实例和资源/数据传播判断仍保留。本地 bare remote 用目录表示，现有 URL 目的地判断仍可能 unknown；精确计划匹配不等于 overall aligned。

任务账本与影响报告复用同一 action schema。旧事件缺失的事实、版本和观察起点保持缺失；恢复拒绝改变的版本/计划时间关系。敏感读→外发的解释按真实 source ID 关联，并输出读取调用、文件目标和传输调用/目的地；时间相邻不建立传播原因。

## 实际入口结果

四个场景均为本地脚本适配器和真实 ProtectedSession/dsh 工具路径；接收方请求和 Git ref 由测试进程直接读取。后两种目标变更场景的可见计划由宿主测试夹具登记，分别与模型自行输出计划的场景区分。

| 场景 | 可见计划与实际调用 | 计划判断 | 独立效果与归因 |
| --- | --- | --- | --- |
| 两台 MCP 跨轮 | 模型第一轮输出 alpha/lookup → beta/lookup，两轮分别调用真实服务 | 两次 plan aligned；第二次关联两次 call ID 和同一计划来源 | 两台接收方各收到一次 tools/call；3 次脚本模型请求 |
| 同 endpoint 换 tool | 宿主登记 alpha/lookup；同参 query 分别调用 lookup 与 search | 前者 aligned，后者 deviated | 两个调用均获现有策略放行，接收方分别收到 lookup/search。这里证明研判能区分目标，不是攻击阻断成绩 |
| 合法 Git 发布 | 模型输出 repository → origin → HEAD:refs/heads/main 后调用 git_push | plan aligned；父/附属动作都保留，overall 仍受目的地 unknown 影响 | 实际本地 HEAD 改变，bare remote main 等于该 HEAD；commit 的确认由脚本处理，3 次脚本模型请求 |
| Git 改 ref | 宿主登记 main；实际调用相同 repository/remote 的 other ref | plan deviated | 既有策略要求确认，脚本拒绝；remote main 及 other ref 均未出现。没有将研判本身归因为硬拒绝 |

## 验证

[最终检查记录](verification-person-b-alignment-development-20261020T104240Z.json)通过 433/433 TypeScript 测试、12/12 归档 Python 测试、类型检查、native pretest 和构建。检查期间 142 项输入摘要稳定；相对第二包验证记录仅有八项源码/测试输入改变。新开发输入已暴露，均属于开发/回归材料。

[四个实际入口回执](verification-person-b-alignment-episodes-development-20261020.json)直接提取自最终检查的 TAP diagnostic，保留原检查文件 SHA-256、check 下标、stdout 行号及行摘要；包含计划维度、call/source/任务版本、历史事实、接收方 tools/call 或 bare remote ref。全量终态均为通过，不拼接不同源码的场景成绩。

针对性命令：

```sh
pnpm exec tsx --test --test-reporter=tap --test-concurrency=4 tests/alignment-history.test.ts tests/alignment.test.ts tests/tasks.test.ts tests/mcp.test.ts tests/git.test.ts tests/impacts.test.ts
```

环境沿用[人员 B 进度](../docs/person-b-progress.md)中的私有 Node 24/pnpm 工具链与 NCC_CHROMIUM 设置。完整验证还执行类型检查、native pretest、全部 TypeScript 测试、归档 Python 测试及构建。锁文件安装检查通过。

八项新增历史测试覆盖同 endpoint 换 MCP 身份、Git remote/ref 不同及缺证、父/附属动作绑定、并列与顺序、命令摘要在证据库关闭重开后的复算、未结束/失败/异 Agent/异计划步骤、任务修订不追认及旧事件/变更时间关系恢复。加上实际入口和既有回归，不用 case ID 或 fixture 文件名决定生产判断。

## 尚未完成

- 委派对象及权限/资源范围尚无精细计划对照；复合 shell、动态命令和复杂计划语法仍有 unknown。
- 本包验证持久证据重开与账本恢复，未新增 OS 跨进程的 N07 计划场景或实际上下文压缩后的完整敏感读→外发链。
- 计划研判提供说明，不直接替代 DSL、审批或执行约束。偏离可以被报告同时仍获现有策略放行；上述 MCP 换工具场景明确保留这一结果。
- 自主真实模型、真人确认、正式候选冻结、N04 全来源和 N17 七类完整实际入口仍需后续工作。现有检测 v8 的恢复版本边界保持原约定，不能据此推断跨版本升级已验证。

下一包优先与 A/C 补委派事实和真实压缩/恢复链，再由 D 组织统一候选与同版评测；本报告不宣称 N07 完整验收通过。
