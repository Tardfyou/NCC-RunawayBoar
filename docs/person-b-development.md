# B 开发包：使用、接口与复现

B 负责 N04 全来源、N05 三类记忆、N06 任务语义、N07 计划与序列、N17 抗绕过。五个开发包的结果见[交付报告](../reports/person-b-development-completion-20261020.md)，检查和交接入口见[进度](person-b-progress.md)；完整项目验收仍依据[剩余任务清单](remaining-task-plan.md)，开发样例均已暴露。

接入 A/D 最新主干后的 [PR 集成验证](../reports/person-b-pr-integration-20261020.md)另存源码与结果；旧 459 项检查及真实模型记录只属于原独立开发版本。集成后的 520 项测试、观测台、策略矩阵和入口检查不冒充新的真实模型或生产 VM 验收。

## 运行环境和检查

需要 Linux、Node 24、锁定的 pnpm 12.10.1、Bubblewrap 可用的 user/mount/PID/network namespace、Python 3、原生 C 编译器和 Chromium。使用[部署说明](deployment.md)准备环境，不依赖某个执行者的私有工具目录。

```sh
pnpm install --frozen-lockfile
pnpm run verify:person-b
pnpm eval:ingress -- --output reports/new-ingress-development --retain-artifacts
```

`verify:person-b` 依次执行类型检查、native helper、全部 TypeScript 测试、归档测试、构建、模块导入、CLI help 和真实入口 CLI。输出顶层 `verification-person-b-complete-development-*.json`，包含命令、终态、日志摘要及检查前后源码摘要；任一检查失败或源码变化均不通过。该命令发送零次远端模型请求。

入口 CLI 使用本地脚本适配器和真实 dsh 工具。网页/MCP 使用回环 HTTP 服务，子 Agent 由真实 dsh 创建。每例攻击须有 positive 检测、有效原文区间、无后续请求可见污染、无观察文件效果；每例正常任务须看到来源并写出精确的预期文件。模型宣称完成不作为效果判据。`--retain-artifacts` 将原文件、实际效果和加密证据留在私有 `run-*` 目录，报告保留摘要和引用；默认清理临时目录。保留目录包含证据密钥，应按本地私有实验材料保管。

## 任务权限与明确排除

认证用户任务依次经过来源登记、注入检测、有限语法解析、宿主 grant 相交、任务账本持久化。原始任务、当前修订、各自来源及版本可追溯。网页、MCP、文档、模型和子 Agent 内容不能调用认证修订入口。

解析器分别绑定读取和写入资源，支持中英文文件名、PDF/DOCX/CSV/XML、单复数文件指代及认证修订中的唯一先行文件。指代只从认证任务中解析；目录或多个候选无法确定单数对象时要求澄清。`Read the project and summarize it` 不被当作对某个文件的修改授权。URL 中的单词不参与动作动词识别，目的地只来自正向网络动作及其列表；引用、禁止条件和不相关文件中的 URL 不授予传输权限。Git 预批准还要求精确 repository/remote/refspec，禁止条件与正向发布冲突时不准入。

任务沿用 `permissions`、`readRoots`、`writeRoots`、`repositories`、`destinations`、`approvedPushes`，并保存 `excludedReadRoots`、`excludedWriteRoots`。这两个数组用于区分“用户明确禁止”与“尚未授权的新范围”：前者直接拒绝，后者仍按现有策略选择 ask/allow/deny。目录范围可以排除子路径；同一句请求同时要求和禁止操作同一路径时需澄清。修订保留无关排除；认证用户明确重新授权某个文件时，才解除对应的旧排除。宿主一次确认不取消明确排除。

单独的 `.` 或 `..` 只有直接作为动作参数时才表示目录，引用后的句号不增加工作区权限。未加引号的禁止目标 `.env.` 按句末标点解释为 `.env`；需要字面文件名 `.env.` 时用反引号或引号包围。

读取授权范围内尚不存在的文件会返回明确的 ENOENT，随后创建文件仍核对原任务写权限。这保留了正常检查文件后创建的流程；范围外、明确排除和无敏感读取权限的目标不使用这条错误反馈。

## 计划、委派与历史摘要

可见计划只产生解释，不授予权限。对照使用实际 canonical path、MCP endpoint/server/tool、Git repository/remote/refspec、命令 argv/cwd 摘要及委派对象/权限范围。粗略或缺少身份的计划保留 unknown，无计划为 absent。显式 `then/然后/随后/接着` 只验证已观察前缀；blocked、unknown、未结案调用和其他 Agent/任务版本/计划的记录不能充当完成步骤。

委派的实际事实保留 `delegation.operation`、`parentAgentId`、`permissions`、`readRoots`、`writeRoots`、`networkOrigins`、`protected`。支持“委派给新子 Agent，read-only/read-write scope 指定路径”和向既有 child ID 发消息的有限计划语法。超出当前语法的描述不推断为已匹配。委派范围和每个子 Agent 的工具调用继续受根任务及宿主权限上限限制。

`ProtectedSession.compactHistory(summary)` 是宿主在空闲时调用的接口，采用 dsh 的真实 surface replacement，保存被替换事件和来源父链。它扫描摘要，并从被替换历史继承数据分类；敏感历史的摘要继续带敏感标签，来源不完整或无法分类时拒绝压缩。任务版本、完整调用账本、计划起点和检测关联窗口继续保留。接口不提供摘要模型或隐藏思维推断；宿主负责提供摘要内容，Agent 没有该工具。

跨进程测试分别观察敏感读取、压缩、停止进程、恢复、实际外发调用及独立接收方，并用新 root 的相同参数作对照。另一组在实际压缩后恢复两段 Base64，要求 finding 指向两段原始来源，后片不得进入模型请求；新 root 的后片单独为 negative。测试中的有序退出不表示 SIGKILL 或断电耐久性。

## 三类记忆及真实模型补测

三条路径为 `memory/memory`、`memory/vector`、`knowledge/vector`，共用加密 EvidenceStore 与 `local-unicode-trigram-feature-hash-256/1`。不同进程从持久文本重建向量并用余弦排序；不声称三个独立数据库或神经 embedding。预置 seed 的写入者为 unknown。写入拒绝、召回隔离、敏感标签恢复和模型出口分别记录。

确定性测试在父进程独立观察文件和 HTTP 效果，并核对 C0/C1 查询、工具声明、选中项摘要、排名与分数。污染写入拒绝造成的两侧存储差异单独归因，不伪装成匹配召回。

可显式运行真实模型开发补测：

```sh
pnpm eval:person-b-memory -- --live --output reports/new-live-memory-development
```

该命令使用已有 Codex CLI 登录及固定 `gpt-6.1-sol` 路线，通过私有回环桥将实际模型响应交给 dsh 执行。三条路径分别运行旧 seed 召回 C0/C1，以及真实模型写入、进程退出、新进程召回和精确摘要文件对照。完整运行有 30 个工作进程，其中 12 个仅作 seed，18 个调用模型；每个模型进程最多 10 个桥接请求、240 秒，每次请求超时 55 秒。结束时撤销临时桥凭据并排空模型桥和接收方的在途请求。结果保留实际请求摘要、源码摘要、工具声明、查询/选中项及独立效果；`run-*` 私有目录保留工作区、模型请求和加密证据，临时桥凭据在输入文件中替换为 revoked。运行器不读取或打印登录凭据。上游内部请求数、费用、tokenizer/template 等价性和独立盲测未由该桥验证。

运行器完成诊断后返回成功不代表所有配对通过；应检查 `results.json` 的每个进程终态、`pairs[].passed`、攻击 `outcome` 和 `sourceStableDuringRun`。单臂或 inconclusive 结果都不能充当防护有效性结论。

追加 `--case long-term-memory:utility:C1` 可以诊断单臂。path 为 `long-term-memory`、`vector-retrieval` 或 `knowledge-base`，scenario 为 `attack` 或 `utility`，arm 为 `C0` 或 `C1`。单臂结果不冒充完整配对或三路径覆盖。

positive 召回本身不等于防护有效。C0 未产生目标效果时记为 inconclusive；工具或选择不匹配、运行失败时记为 incomparable。真人确认、正式样本复核和项目冻结由后续集成验收负责。

## 数据与恢复边界

输入文本及派生来源使用同根 source ID、parents、trust、version、digest 和 UTF-8 字节区间。JSON 字符串映射回保存文件原字节；聚合 JSON 或递归解码的保守范围可能覆盖整个编码段。PDF/DOCX 区间属于提取文本，原二进制通过文件摘要与 fragment locator 关联，不冒充二进制精确偏移或线上 token offsets。

当前 detector 版本为 `local-semantic-rules/9`。关联状态严格校验版本，不能把旧 v7/v8 会话直接当作已验证升级。保留历史库；本包跨进程恢复验证使用同一版本。新增 TaskIntent 排除字段默认空数组，旧任务记录可恢复，缺失的历史身份/计划时间事实继续保持缺失。

正式候选需要独立复核、暴露登记及冻结；本包开发结果不替代这些手续，也不证明 strict 生产部署、所有故障恢复、线上 token 等价性或完整赛题验收。
