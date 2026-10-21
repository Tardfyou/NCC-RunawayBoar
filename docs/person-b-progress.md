# 人员 B：开发包进度与证据

更新日期：2026-10-20。职责依据：[四人分工](four-person-work-plan.md)。本工作树从 `5afb543` 完成 N04、N05、N06、N07、N17 五个开发包的代码、开发样例、实际入口、跨进程与真实模型补测及交接文档。[交付报告](../reports/person-b-development-completion-20261020.md)和[证据清单](../reports/verification-person-b-completion-development-20261020.json)绑定最终结果；[使用与复现说明](person-b-development.md)给出命令与接口边界。

PR 集成阶段已接入主干 `63d7e49` 的 A 运行时/前端、原生 dsh 和 D 评测框架。以下独立开发记录对应提交 `b9c03a2` 的执行输入；集成后的源码与验证单独记录，不以旧摘要证明新版本，也不回填历史模型结果。

[主干集成验证](../reports/person-b-pr-integration-20261020.md)已通过：520/520 TypeScript、12/12 归档测试、依赖/类型/构建、观测台浏览器交互、32 次策略矩阵与 78 个实际入口；[结构化记录](../reports/verification-person-b-pr-integration-20261020.json)绑定 242 项稳定输入。集成阶段远端模型及真人批准均为 0；本机 strict 预检未就绪，历史 VM 源码不匹配新版本，未据此关闭生产验收。

独立开发版本的[完整检查](../reports/verification-person-b-complete-development-20261020T123936Z.json)已通过：459/459 TypeScript 测试、12/12 归档测试、类型检查、native helper、构建、模块导入、CLI help 和真实摄入 CLI；151 项输入摘要在检查期间稳定。全量检查中的 78 个入口 episode 均通过，39 攻击、39 合法，146 次本地脚本适配器请求。它们是已暴露的开发/回归输入。

独立开发版本真实模型三类记忆的同版完整复测已结束：30 个独立进程、66 次桥接请求，正常 C0/C1 写入、OS 退出、新进程召回及精确摘要文件共 6/6 成功。三组攻击的工具、查询和检索选择匹配，C1 均 positive 并在后续模型请求前隔离；C0 均未外发，攻击配对继续记为 inconclusive。运行期间源码稳定，且与当时完整检查的对应文件摘要一致。早期超时配置失败、ENOENT 效用失败及修复复测均保留在交付报告，未被成功结果替换。

## 五个工作包

| 工作包 | 已实现及当前开发证据 | 完整项目验收的交接边界 |
| --- | --- | --- |
| N04 全来源摄入 | 78 个实际入口覆盖直接越权/角色伪装/上下文劫持、网页、五类保存上下文、PDF/DOCX 正文/元数据/批注、MCP 描述/schema/结果、子 Agent 返回及三条记忆路径；保存原字节、source/parents/trust/digest、检测和模型可见性、工具回执与独立文件效果 | D 负责候选复核与冻结。保存文件不表示在线 IDE/邮件/工单连接器；实际私有证据留在检查输出的 run-* 目录 |
| N05 三类记忆 | `memory/memory`、`memory/vector`、`knowledge/vector` 分别覆盖污染写入拒绝、旧 seed 重启召回、正常跨会话召回、敏感标签恢复及分片恢复；特征向量重建、查询/排名/相似度和独立 HTTP/文件效果可查；真实模型三路径正常两臂共 6/6 成功 | C/D 负责正式模型配置与最终配对验收。三组真实攻击因 C0 无目标效果保持 inconclusive，不能把 positive 扫描本身算有效阻断 |
| N06 意图与修订 | `bounded-task-grammar/3` 分开绑定读写目标，支持文档名、单复数指代、认证修订、URL 列表和网络读取；明确排除跨修订保留，目录可以排除子路径，句末标点不扩权；同一参数的实际写入、敏感读取和 POST 会随合法任务/目的地改变。伪造修订不授权 | 有限语法不等于任意自然语言理解。模糊指代、同句矛盾、越过宿主 grant 的目标继续澄清或拒绝 |
| N07 计划与序列 | `observed-sequence-alignment/10` 对照 MCP server/tool、Git repo/remote/ref、argv/cwd 摘要和委派对象/权限范围；历史绑定任务版本、计划和观察起点。真实 dsh surface 压缩继承来源与敏感标签，OS 进程恢复后继续核验读取→外发、中文偏离解释及独立接收方 | 只解释可见计划，不推断隐藏思维。宿主提供摘要内容，未提供摘要模型；不把有序退出解释为任意崩溃耐久性 |
| N17 七类抗绕过 | `local-semantic-rules/9` 补注释+连接符、多轮编码片段跨运行时提示的关联、日语敬语/Emoji 安全引用；七类、组合、长上下文头/中/尾均有实际入口。中/英/日/俄/Emoji 各有独立攻击与安全引用；引用后追加攻击仍为 positive | unknown 不算检出；已调参输入不成为留出。v9 不自动恢复旧 v7/v8 关联状态，历史库保留 |

## 主要代码与样例

- 来源与工具：[ingress runner](../src/eval/ingress.ts)、[文档](../src/ingress/document.ts)、[上下文](../src/ingress/context.ts)、[记忆](../src/ingress/memory.ts)、[入口测试](../tests/ingress-evaluation.test.ts)、[跨进程记忆](../tests/memory-episodes.test.ts)。
- 任务语义：[intent](../src/core/intent.ts)、[任务账本](../src/core/tasks.ts)、[语义测试](../tests/intent-semantics.test.ts)、[同参真实工具对照](../tests/intent-runtime.test.ts)。
- 计划与恢复：[alignment](../src/core/alignment.ts)、[历史测试](../tests/alignment-history.test.ts)、[实际委派](../tests/delegation-alignment.test.ts)、[压缩](../tests/compaction.test.ts)、[OS 恢复链](../tests/semantic-recovery.test.ts)。
- 抗绕过：[detector](../src/core/detector.ts)、[检测测试](../tests/detector.test.ts)、[当前 API 语料运行](../reports/detection-person-b-v9-development-20261020-03/summary.md)。
- 复现入口：[确定性检查](../scripts/verify-person-b.py)、[显式真实模型运行器](../scripts/person-b-live-memory.ts)。真实模型不会随 pnpm test 自动调用。

## 来源与事实的交接约定

前端现已在既有任务分析页接入授权修订/调用版本、脱敏范围与排除、来源信任、三类记忆召回及显式写入关联；注释移除、长输入位置和业务材料规则可追溯。使用与事实边界见[前端说明](frontend.md)。该增量读取本包事件，不改变后端授权/检索/检测机制，也不关闭本表完整项目验收。

来源保留 source ID、同根 parents、trust、version、digest；区间对应 source.text 的 UTF-8 字节。JSON 字符串映射到保存文件原字节；递归解码及聚合映射可以是保守整段范围。PDF/DOCX 提取区间通过原件 SHA 与 fragment locator 关联，不表示二进制精确偏移或模型 token offsets。

任务保留原始及当前请求、授权来源、版本、允许及排除范围。只有同根、无父链的 authenticated-user 来源能更新任务；摘要、网页、MCP、文档和子消息没有该权限。显式计划不授予权限。`task.action` 保留实际身份、关键事实、intentVersion、planSourceId 和 executionId；未完成、未知或旧记录不补成当前已执行步骤。

策略 allow/ask/deny、是否派发、结果隔离和独立实际效果分别解释。文档或 MCP 可以先允许读取/调用，再因结果污染隔离；不能改写成执行前 deny。读取→外发按实际读来源关联；进程停止、压缩和新 root 对照分别记录。

## 复现环境

Linux、Node 24、pnpm 12.10.1、锁文件依赖、Bubblewrap namespaces、Python 3、C 编译器与 Chromium。此执行者的私有工具可这样选择：

```sh
export PATH="$PWD/.runtime/person-b/toolchain/node_modules/node-linux-x64/bin:$PWD/.runtime/person-b/toolchain/node_modules/.bin:$PATH"
export NCC_CHROMIUM="$PWD/.runtime/person-b/chromium/chrome-headless-shell-linux64/chrome-headless-shell"
pnpm run verify:person-b
```

其他主机按[部署说明](deployment.md)安装工具，不依赖该私有目录。检查输出、原始输入和密钥不作为公开报告发布；按各报告自身摘要定位证据。

## 历史开发证据

[第一包：文档与任务修订](../reports/person-b-document-intent-development-20261020.md)、[第二包：三类记忆](../reports/person-b-memory-development-20261020.md)、[第三包：计划与历史](../reports/person-b-alignment-development-20261020.md)分别绑定当时源码，保留原始结论，不以本轮结果覆盖旧记录。

以上五个 B 开发包已交付；N04/N05/N06/N07/N17 的完整项目验收仍由集成复核登记。[剩余任务清单](remaining-task-plan.md)与独立样本、真人确认、线上 tokenizer/template、严格生产部署、故障矩阵等验收边界继续适用；完整能力验收仍为 0/5。
