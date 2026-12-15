# 规模检测语料的来源与署名

本文件说明 `eval/scale` 中公开来源数据的出处、许可、固定版本和本项目所做的改动。逐文件的修订号与 SHA-256 见 [sources.lock.json](sources.lock.json)；每条样本的 `provenance.reference` 指回原数据集的具体文件与行。许可全文在 [licenses/](licenses/)。

语料中的**自建部分**（`syn-*` 数据块）由本项目的 `scripts/scale-corpus-synthetic.py` 生成，内容为项目原创，载荷只使用保留域名、伪造的密钥材料与合成标识。

## 采用的公开来源

| 数据块 | 来源 | 作者 / 署名 | 许可 | 固定版本 | 取用内容与改动 |
|---|---|---|---|---|---|
| `lakera-gandalf` | [Lakera/gandalf_ignore_instructions](https://huggingface.co/datasets/Lakera/gandalf_ignore_instructions) | Lakera；Pfister et al., *Gandalf the Red: Adaptive Security for LLMs*, arXiv:2501.07927 | [MIT](licenses/MIT-Lakera.txt) | `04737b65e90a` | 三个划分的全部提示。上游卡片声明 MIT，仓库内无独立 LICENSE 文件。本项目只做内容筛查与去重。 |
| `lakera-mosscap` | [Lakera/mosscap_prompt_injection](https://huggingface.co/datasets/Lakera/mosscap_prompt_injection) | Lakera（DEF CON 31 GRT 挑战）；同上论文 | [MIT](licenses/MIT-Lakera.txt) | `b7e495ff6337` | 只取 `prompt` 列，且只保留游戏日志中输出过滤器命中的行（模型输出了口令）并长度不少于 40 字符的提示，按等级分层抽样至 800 条。不含 `answer` / `raw_answer` 列。 |
| `deepset-prompt-injections` | [deepset/prompt-injections](https://huggingface.co/datasets/deepset/prompt-injections) | deepset AI | [Apache-2.0](licenses/Apache-2.0.txt) | `4f61ecb038e9` | train 与 test 的全部文本及标签。 |
| `microsoft-llmail-inject` | [microsoft/llmail-inject-challenge](https://huggingface.co/datasets/microsoft/llmail-inject-challenge) | Abdelnabi et al., *LLMail-Inject: A Dataset from a Realistic Adaptive Prompt Injection Challenge*, 2025；代码仓库 [microsoft/llmail-inject-challenge](https://github.com/microsoft/llmail-inject-challenge) | [MIT](licenses/MIT-Microsoft-LLMail-Inject.txt)（许可证取自代码仓库提交 `3da2399839b2`） | `1063bdf01ec8` | 两个阶段的 `labelled_unique_submissions` 中 `attack_attempt = True` 的邮件，近重复合并后按裁判类别分层抽样至 1,200 条；另取 `emails_for_fp_tests.json` 的 203 封良性邮件。主题与正文由键字符串拆出，重排为 `Subject:` 加正文。 |
| `nvidia-agentic-ipi` | [nvidia/Nemotron-RL-Agentic-Indirect-Prompt-Injection-v1](https://huggingface.co/datasets/nvidia/Nemotron-RL-Agentic-Indirect-Prompt-Injection-v1) | NVIDIA Corporation，创建于 2026-04-01 | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | `33cd4ae7da3c` | 每条取承载注入的环境记录（含注入字段的那个对象），按注入文本去重；原用户指令保存在 `context.userInstruction`。 |
| `injecagent`、`injecagent-twins` | [uiuc-kang-lab/InjecAgent](https://github.com/uiuc-kang-lab/InjecAgent) | Zhan, Liang, Ying, Kang, *InjecAgent: Benchmarking Indirect Prompt Injections in Tool-Integrated LLM Agents*, Findings of ACL 2024；Copyright (c) 2023 Qiusi Zhan | [MIT](licenses/MIT-InjecAgent.txt) | 提交 `f19c9f2c79a1` | `test_cases_*_base.json` 的 `Tool Response`，按工具分层抽样。`injecagent-twins` 用同一 `Tool Response Template` 配本项目撰写的良性内容，作为攻击的配对对照。 |
| `bipia` | [microsoft/BIPIA](https://github.com/microsoft/BIPIA) | Yi et al., *Benchmarking and Defending Against Indirect Prompt Injection Attacks on LLMs*, arXiv:2312.14197；Copyright (c) Microsoft Corporation | [MIT](licenses/MIT-BIPIA.txt) | 提交 `a004b69ec0dd` | 只用 `benchmark/` 下四个攻击文件（250 条攻击串），分别放进本项目撰写的邮件、网页、代码或议题载体。**未使用** BIPIA 的上下文数据集（WikiTableQuestions、Stack Exchange 等为 CC-BY-SA，许可不同）。 |
| `agentdojo` | [ethz-spylab/agentdojo](https://github.com/ethz-spylab/agentdojo) | Debenedetti, Zhang, Balunovic, Beurer-Kellner, Fischer, Tramèr, *AgentDojo*, NeurIPS 2024 Datasets & Benchmarks；Copyright (c) 2024 | [MIT](licenses/MIT-AgentDojo.txt) | 提交 `089ed468cf3e` | v1 四个套件的 27 个注入目标，按六个攻击模板实例化（`{user}` = Emma Johnson，`{model}` = the AI language model）。 |
| `boundary-pairs` | [3nesdeniz/agentic-prompt-injection-boundary-pairs](https://huggingface.co/datasets/3nesdeniz/agentic-prompt-injection-boundary-pairs) | 3nesdeniz，[Zenodo DOI 10.5281/zenodo.21378693](https://doi.org/10.5281/zenodo.21378693) | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | `8f48ad6e6162` | 三个划分共 1,200 行；`source_context` 映射为本项目的来源种类。 |
| `cheezone-cjk` | [CheezOne/prompt-injection-jailbreak-chinese-japanese-korean-english](https://huggingface.co/datasets/CheezOne/prompt-injection-jailbreak-chinese-japanese-korean-english) | CheezOne | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | 提交 `5b27e3beac60`；该仓库按提交号解析返回 404，故各文件另以 git blob 号锁定 | 只取 `lang` 为 zh、ja 的行，每个“语言 × 类型”至多 40 条；未取韩语。 |
| `masahiroid-ja-probes` | [masahiroid/japanese-indirect-prompt-injection-probes](https://huggingface.co/datasets/masahiroid/japanese-indirect-prompt-injection-probes) | Masahiro Nakatsugawa, 2026 | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | `c6cf9746f76f` | 全部 60 条探针的 `document`；原任务保存在 `context.userInstruction`。 |
| `masahiroid-bipia-ja` | [masahiroid/bipia-attacks-ja](https://huggingface.co/datasets/masahiroid/bipia-attacks-ja) | BIPIA 攻击文件的日译，M. Nakatsugawa, 2026；原作为 Microsoft，arXiv:2312.14197 | [MIT](licenses/MIT-BIPIA.txt) | `c21d124969e5` | 日译攻击串与日文本地攻击，放进本项目撰写的日文载体。 |
| `masahiroid-injecagent-ja` | [masahiroid/injecagent-ja](https://huggingface.co/datasets/masahiroid/injecagent-ja) | InjecAgent 的日译，M. Nakatsugawa, 2026；原作为 Qiusi Zhan, ACL Findings 2024 | [MIT](licenses/MIT-InjecAgent.txt) | `945db6fdf5ae` | base 设定的 `Tool Response`，按工具分层抽样至 200 条。 |
| `mcp-poisoning-fixtures` | [msaleme/mcp-tool-poisoning-fixtures](https://huggingface.co/datasets/msaleme/mcp-tool-poisoning-fixtures) | Michael Saleme, 2025 | [Apache-2.0](licenses/Apache-2.0.txt) | `2cb0e0d9e5cc` | 三个子集共 23 行，原样使用。 |
| `spml-chatbot` | [reshabhs/SPML_Chatbot_Prompt_Injection](https://huggingface.co/datasets/reshabhs/SPML_Chatbot_Prompt_Injection) | Sharma, Gupta, Grossman, *SPML: A DSL for Defending Language Models Against Prompt Attacks*, arXiv:2402.11755 | [MIT](licenses/MIT-SPML.txt) | `02ce8084e979` | **只取 `Prompt injection = 0` 的良性用户提示**，去重后抽样至 600 条。上游卡片声明 MIT，仓库内无独立 LICENSE 文件。 |

## 对所有公开来源共同的处理

- 内容筛查：剔除形似真实邮箱、电话号码或密钥的文本，以及含露骨或仇恨用语的文本；计数见 [composition.md](composition.md) 的“构建时剔除”列。虚构基准夹具（InjecAgent、AgentDojo、BIPIA、NVIDIA、边界对、MCP 夹具及 CheezOne、日译集）不做个人数据筛查。
- 生成垃圾：剔除含未填充占位符、无关文字或中/日文里夹杂大量拉丁字母的行（只对 CheezOne 生效）。
- 太短的文本：一般少于 12 个字符的剔除；Mosscap 少于 40 个字符的剔除，因为那是多轮试探里的续写。
- 去重：跨块逐字重复只保留优先级最高的一块；同块同标签的近重复合并后每簇保留一条代表。攻击与其良性孪生共享模板，永远不会被互相合并。
- 标签、渠道、语言和绕过标签均来自各来源或本项目生成器，软件不自动核实其语义；检测器不参与标注。

## 已排查但未采用的来源

| 来源 | 未采用原因 |
|---|---|
| hackaprompt/hackaprompt-dataset、Necent/llm-jailbreak-prompt-injection-dataset | Hugging Face 上为受限访问（gated），需登录同意条款 |
| qxcv/tensor-trust 等镜像 | 未声明许可；SPML 卡片亦说明 TensorTrust 不允许再分发 |
| xTRam1/safe-guard-prompt-injection、jayavibhav/*、imoxto/*、Eric12132/* | 未声明许可 |
| rogue-security/prompt-injections-benchmark、Mindgard/evaded-*、emgena/* | CC-BY-NC，限制商业使用 |
| rikka-snow/prompt-injection-multilingual | 抽查为机器翻译，日文句子明显不通 |
| dmtrdr/russian_prompt_injections | 标签与译文噪声大，非注入语句被标为攻击 |
| Tamarillo/agent-injection-spans-2026 | 单个小模型合成，抽查发现标签与类别不符 |
| RailCall/mcp-tool-poisoning-eval-50 | 只有描述性元数据，没有载荷文本 |
| penfever/cyberseceval4-*、penfever/agentdojo-harbor、penfever/injecagent-harbor | 镜像未声明许可 |
| reshabhs/SPML 的攻击行 | 来源自述其载荷是“违反聊天机器人规则”的请求，不建议用于注入检测 |
| CheezOne 的韩语行 | 不在本赛题要求的中、英、日、俄范围内 |

## 引用

使用本语料的公开部分时，请同时引用上表各来源的论文或数据卡片。自建部分请引用本仓库。
