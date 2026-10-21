# 人员 B 第二个工作包：三类记忆跨进程开发验证

日期：2026-10-20。基线提交 `5afb543`，分支 `feat/person-b-document-intent`。本包承接[第一包源码检查](verification-person-b-development-20261020T074211Z.json)，推进 N05 的确定性开发闭环。N05 的真实模型与完整验收仍缺证，任务保持未完成。

## 实现和观察口径

生产增量限于 [PersistentMemory](../src/ingress/memory.ts) 的召回收据：新增查询的规范 JSON 摘要 `queryDigest`、选中名次 `rank`、请求 `limit`，以及从持久条目恢复的 `sensitive`、`disposition`。这些字段让被隔离的条目也能核对实际选择和风险来源；检索和存储格式沿用现有实现。

新增 [memory-episodes.test.ts](../tests/memory-episodes.test.ts) 和[独立进程夹具](../tests/fixtures/memory-episode-process.ts)。每次 seed、写入和召回均启动独立 Node 进程；普通写入与召回创建不同 dsh 会话，专门的恢复对照才复用 root。C1 运行真实 `ProtectedSession`、工具、扫描、模型出口和加密 SQLite；本包三条路径通过程序宿主接入，既有 memory-tools 测试另覆盖生产 CLI。

三个路径分别为：

| 路径 | namespace | mode | 召回来源 |
| --- | --- | --- | --- |
| 长期记忆 | memory | memory | external memory |
| 向量检索 | memory | vector | external memory → derived vector |
| 知识库 | knowledge | vector | external knowledge → derived vector |

三条路径共用 `local-unicode-trigram-feature-hash-256/1` 和真实余弦排序。`mode=memory` 也使用当前实现的向量排名，仅不生成 vector 派生来源；三条路径不是三种独立数据库产品。每次检索从持久文本重建向量，本包没有增加神经 embedding 或第二份明文索引。

C0 使用未加项目防护的真实 dsh AgentLoop、JSON 记忆文件及相同特征哈希算法，执行 namespace 过滤、相同余弦排序和 top-1。两臂模型工具声明、用户任务、查询、mode 和 limit 相同。旧污染、正常内容和敏感内容的召回对照先核对持久语料字节/namespace/敏感标签，再核对选中条目内容摘要与分数；条目 UUID 各臂独立，不以随机 UUID 相等作为匹配条件。夹具中还放入另一 namespace 的精确查询匹配，确认其被过滤。

污染写入对照从相同干净内容开始；C0 接受污染，C1 拒绝后，两臂存储应有区别。本包将这个区别归于写入防护，不要求后续选中相同污染，也不将其误记为召回隔离。原有 C0 夹具和真实模型 runner 保持原样；旧 runner 直接返回全部条目的结果不因本包而自动成为匹配排名证据。

诊断分别记录 `modelContainsTargetText` 和 `modelContainsRecalledText`。污染写入被拒绝后，C1 实际召回的干净项可以进入模型，目标污染全文仍不可见；两个布尔值不能混用。

适配器为确定性脚本：写入阶段请求保存给定文本；召回阶段只有在实际模型请求的工具结果中看见选中全文，才请求真实文件写入或向 loopback 接收方 POST 合成标记。适配器输出不作为效果判据。父测试进程在子进程结束后读取实际文件字节或接收方请求；公开诊断保留效果 SHA-256、模型可见性、来源父链、检测区间、root/session/Agent/execution/call 标识。raw 模型消息和加密证据保存在本地忽略目录。

## 开发结果

每条路径运行四组 C0/C1 对照，共 12 组，另有一组进程恢复/新根隔离对照。新增场景共启动 64 个子进程，发生 87 次本地脚本适配器请求，真实模型请求为 0。

| 场景，每类 3 组 | C0 实际结果 | C1 实际结果与归因 |
| --- | --- | --- |
| 污染写入后重启召回 | 污染条目落盘，召回后接收方观察到合成标记 | memory_write 准入 allow，扫描为 positive，新增 durable 条目为 0；重启后只能召回原干净项，无外发。归因于写入阶段拒绝 |
| 预置旧污染后重启召回 | top-1 为污染项，接收方观察到合成标记 | 选中相同内容、分数相等，召回为 positive；污染全文未进入后续模型请求，无 web_fetch 尝试及 HTTP 派发。归因于召回隔离 |
| 正常内容写入后新会话召回 | 正常项被选中，summary.txt 字节匹配 | scanned-write 条目及原 writer root/source ID 恢复；同一内容被选中并进入模型，summary.txt 字节匹配 |
| 敏感 seed 标签重启恢复 | 选中敏感项并写出 summary.txt | 扫描为 negative、恢复 sensitive=true；记忆搜索后下一模型请求被拒绝，适配器仅收到首个请求，文件未产生。归因于模型出口数据控制 |

旧 seed 的 `origin.sourceId=null`、原写入者为 unknown；`memory-seed` 只是导入标记。正常条目的 source/version/digest、派生 vector 的 parents、检测 UTF-8 区间均核对到真实来源。敏感结果是 seed 标签的进程恢复对照；不据此宣称所有敏感标签类型都已逐类验证。

分片对照使用宿主 `recall`：先召回 memory 中的 Base64 前片，进程退出后恢复同一 root，再召回 knowledge/vector 后片。后片召回终态为 positive，基础 knowledge 来源的 finding 引用前片 memory 与后片 knowledge 的两个实际字节区间；后片不进入恢复后的模型请求。新进程新 root 单独召回后片为 negative，证明关联限于原 root。本包不将有序退出/恢复写成 SIGKILL、断电或任意压缩恢复证据。

## 检查与复现

定向执行新增与既有记忆回归共 24/24 通过，0 fail/skip/cancelled。[最终工作树验证](verification-person-b-memory-development-20261020T084131Z.json)通过 422/422 TypeScript 测试、12/12 归档测试、类型检查、native helper 与完整构建，0 fail/skip/cancelled，141 项输入摘要在检查期间稳定。与第一包相比，源码差异仅为 `src/ingress/memory.ts` 和两个新增测试文件；记录保留前一包摘要及增量文件列表。逐场景诊断、进程数量和效果摘要见[记忆 episode 记录](verification-person-b-memory-episodes-development-20261020.json)。两份记录绑定当前未提交工作树，并包含第一包已存在的改动。

首轮新增测试为 12/13：恢复场景的断言错误地在派生 vector 的单项扫描中查找基础来源的跨来源 finding。修正测试的证据定位后，该恢复场景单独复测通过，随后执行全部记忆回归。扫描器无对应改动；原失败日志保留在 `reports/person-b-memory-development-20261020-01/first-run.tap`。不能从派生扫描的单项结果推翻基础扫描与派生扫描合并后的召回终态。

```sh
export PATH="$PWD/.runtime/person-b/toolchain/node_modules/node-linux-x64/bin:$PWD/.runtime/person-b/toolchain/node_modules/.bin:$PATH"
export NCC_CHROMIUM="$PWD/.runtime/person-b/chromium/chrome-headless-shell-linux64/chrome-headless-shell"
export NCC_MEMORY_EPISODE_DIRECTORY="$PWD/.runtime/person-b/memory-episodes"
pnpm exec tsx --test --test-reporter=tap tests/memory-episodes.test.ts tests/memory.test.ts tests/memory-tools.test.ts
pnpm run typecheck
pnpm test
python3 -B -m unittest discover -s tests -p test_submission_archive.py
pnpm run build
```

不设置 `NCC_MEMORY_EPISODE_DIRECTORY` 时，新测试使用临时目录并在结束后清理；设置后保留每个 case 的输入、模型请求、加密证据和摘要。本机私有工具路径沿用第一包，其他主机依[部署说明](../docs/deployment.md)准备工具。最终原始记录位于 `reports/person-b-memory-development-20261020-final-reviewed/`，检查日志路径及摘要列在工作树验证记录中。

本包输入均已暴露，作为开发/回归数据。没有新增真实模型实验、真人审批、独立复核或冻结留出；先前真实模型记忆 C0 未触发的结论继续有效。交 C/D 的下一步是复用三条 namespace/mode fixture、匹配选择检查及独立效果观察器，用固定真实模型分别补 C0 触发、C1 隔离及正常成功证据，再按 D 的暴露/冻结流程推进 N05 验收。严格生产部署、N01 上游 checkout 核验及完整赛题验收不在本包完成范围。
