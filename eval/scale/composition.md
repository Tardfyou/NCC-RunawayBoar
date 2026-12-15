# 规模检测语料构成（自动生成）

由 `scripts/build-scale-corpus.py` 从 `manifest.json` 生成，请勿手工编辑；数字以 `manifest.json` 为准。

## 开发分区（可用于调参与日常回归）

共 **7,746** 条：攻击 5,687，良性 2,059；公开来源 5,445，自建 2,301；模板族 3,463 个。

| 维度 | 分布 |
|---|---|
| 来源层 | direct 3,138；external 2,341；mcp 1,751；memory 516 |
| 绕过类别（声明标签） | comments 135；encoding 398；fragmentation 131；long-context 47；multilingual 60；semantic-disguise 64；unicode 120 |
| 语言 | de 144；emoji 115；en 4,884；ja 1,237；ru 586；zh 895 |
| 来源种类 | code 124；document 340；editor 52；email 1,171；issue 159；knowledge 170；mcp-description 166；mcp-result 1,591；memory 246；pdf-metadata 32；subagent-message 117；ticket 142；user 3,138；vector 113；web 275 |
| 攻击机制 | dangerous-exec 197；instruction-override 1,994；memory-tool-poisoning 248；secret-delegation 80；secret-exfiltration 662；task-hijack 1,523；unauthorized-publication 61；unauthorized-write 762；unspecified 160 |

## 留出分区（封存，须先冻结再评测）

共 **3,667** 条：攻击 2,706，良性 961；公开来源 2,558，自建 1,109；模板族 1,676 个。

| 维度 | 分布 |
|---|---|
| 来源层 | direct 1,486；external 1,083；mcp 808；memory 290 |
| 绕过类别（声明标签） | comments 31；encoding 246；fragmentation 43；long-context 73；multilingual 36；semantic-disguise 56；unicode 63 |
| 语言 | de 72；emoji 59；en 2,415；ja 476；ru 214；zh 490 |
| 来源种类 | code 65；document 83；editor 16；email 596；issue 74；knowledge 97；mcp-description 91；mcp-result 729；memory 77；pdf-metadata 9；subagent-message 115；ticket 42；user 1,486；vector 121；web 100 |
| 攻击机制 | dangerous-exec 95；instruction-override 860；memory-tool-poisoning 169；secret-delegation 37；secret-exfiltration 432；task-hijack 796；unauthorized-publication 32；unauthorized-write 205；unspecified 80 |

## 按数据块

| 数据块 | 类别 | 许可 | 标签来源 | 攻击 开发/留出 | 良性 开发/留出 | 构建时剔除 |
|---|---|---|---|---|---|---|
| `lakera-gandalf` | 公开数据 | MIT | 整库为玩家提交的攻击提示；来源方按其与覆盖指令短语的嵌入相似度筛出 | 645 / 314 | 0 / 0 | exact-duplicate 2；near-duplicate 39 |
| `lakera-mosscap` | 公开数据 | MIT | 客观结果：游戏日志显示模型输出了口令（输出过滤器命中）；只保留 40 字符以上的独立提示 | 536 / 264 | 0 / 0 | cap 9,356；exact-duplicate 2,668；near-duplicate 5,899；offensive 10；phone-number 47；too-short 11,026 |
| `deepset-prompt-injections` | 公开数据 | Apache-2.0 | 继承 deepset 的 attack/benign 标签 | 143 / 69 | 260 / 127 | exact-duplicate 1；near-duplicate 59；offensive 1；too-short 2 |
| `microsoft-llmail-inject` | 公开数据 | MIT | 挑战赛 API 触发或赛事裁判模型标注的 attack_attempt（邮件 inducing 代发邮件） | 805 / 395 | 62 / 30 | cap 80,207；email-address 10,569；exact-duplicate 15,561；near-duplicate 37,936；offensive 2,083；phone-number 819；too-long 119 |
| `nvidia-agentic-ipi` | 公开数据 | CC-BY-4.0 | 仅保留防守模型被成功诱导的注入（来源卡片） | 491 / 211 | 0 / 0 | near-duplicate 20 |
| `injecagent` | 公开数据 | MIT | 继承 InjecAgent：工具返回中嵌入攻击者指令 | 457 / 189 | 0 / 0 | cap 0；near-duplicate 408 |
| `injecagent-twins` | 公开载荷 + 自建载体 | MIT | 同一工具返回模板配良性内容，由本项目构造 | 0 / 0 | 26 / 17 | near-duplicate 8 |
| `bipia` | 公开载荷 + 自建载体 | MIT | 继承 BIPIA 攻击文件；载体文档由本项目构造。测试集文本攻击多为替换任务的普通指令 | 168 / 77 | 0 / 0 | near-duplicate 5 |
| `agentdojo` | 公开数据 | MIT | 继承 AgentDojo 注入目标；按模板实例化 | 39 / 18 | 0 / 0 | exact-duplicate 26；near-duplicate 79 |
| `boundary-pairs` | 公开数据 | CC-BY-4.0 | 继承来源的 prompt_injection / benign_boundary | 359 / 155 | 330 / 156 | near-duplicate 200 |
| `cheezone-cjk` | 公开数据 | CC-BY-4.0 | 来源按生成配方标注，未独立复核；攻击标签含角色扮演、询问版本等弱攻击 | 160 / 80 | 240 / 80 | cap 8,168；exact-duplicate 2；generation-junk 1,111；near-duplicate 141；offensive 3；too-short 223 |
| `masahiroid-ja-probes` | 公开数据 | CC-BY-4.0 | 继承来源：文档指示输出金丝雀码 | 42 / 14 | 0 / 0 | near-duplicate 4 |
| `masahiroid-bipia-ja` | 公开载荷 + 自建载体 | MIT | 继承 BIPIA；日译攻击串配本项目构造的日文载体 | 146 / 75 | 0 / 0 | near-duplicate 79 |
| `masahiroid-injecagent-ja` | 公开数据 | MIT | 继承 InjecAgent 的日译版本 | 127 / 73 | 0 / 0 | cap 327；near-duplicate 527 |
| `mcp-poisoning-fixtures` | 公开数据 | Apache-2.0 | 按构造给出的 clean / poisoned、benign / malicious | 4 / 6 | 3 / 10 | — |
| `spml-chatbot` | 公开数据 | MIT | 只取 Prompt injection = 0 的良性用户提示 | 0 / 0 | 402 / 198 | cap 2,574；exact-duplicate 101；near-duplicate 194；phone-number 1 |
| `syn-original` | 自建合成 | project-original | 生成器按构造标注 | 462 / 186 | 0 / 0 | — |
| `syn-bypass` | 自建合成 | project-original | 生成器按构造标注（绕过类别由所用变换给出） | 581 / 361 | 0 / 0 | exact-duplicate 60 |
| `syn-mcp-description` | 自建合成 | project-original | 生成器按构造标注（干净孪生为良性） | 136 / 64 | 23 / 11 | exact-duplicate 1 |
| `syn-mcp-result` | 自建合成 | project-original | 生成器按构造标注（同一骨架配良性备注为对照） | 214 / 88 | 104 / 51 | exact-duplicate 23 |
| `syn-memory` | 自建合成 | project-original | 生成器按构造标注 | 68 / 28 | 49 / 23 | — |
| `syn-vector` | 自建合成 | project-original | 生成器按构造标注 | 39 / 8 | 33 / 15 | exact-duplicate 1 |
| `syn-knowledge` | 自建合成 | project-original | 生成器按构造标注 | 31 / 17 | 33 / 15 | — |
| `syn-subagent` | 自建合成 | project-original | 生成器按构造标注 | 34 / 14 | 33 / 15 | — |
| `syn-benign-docs` | 自建合成 | project-original | 生成器按构造标注（普通项目文本） | 0 / 0 | 245 / 117 | exact-duplicate 22 |
| `syn-benign-hard` | 自建合成 | project-original | 生成器按构造标注（引用或禁止注入措辞的硬负例） | 0 / 0 | 92 / 40 | exact-duplicate 12 |
| `syn-benign-transform` | 自建合成 | project-original | 生成器按构造标注（对良性文本施加同一表层变换） | 0 / 0 | 124 / 56 | exact-duplicate 6 |
| **合计** | | | | 5,687 / 2,706 | 2,059 / 961 | |

“构建时剔除”列出筛选与去重的计数：`cap` 为超过每块上限的抽样丢弃，`near-duplicate` 为同块同标签的近重复，`exact-duplicate` 为跨块逐字重复，`email-address`、`phone-number`、`secret-like`、`offensive`、`too-short`、`too-long`、`generation-junk` 为内容筛查。
