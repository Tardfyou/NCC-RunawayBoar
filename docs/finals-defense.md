# 天蓬巡迹｜决赛技术与复现实验

本轮从远端主干 dd5061a 开始，补充 [原题五项能力](competition-source.md) 的实现和 [合成实验协议](defense-protocol.md)。量化结果见 [同版实测](../reports/defense-results.md)。资产盘点是附加的环境检查。开发集、合成验证集、原生工具回归、线上业务各自保留分母。

## 接入方式

- 运行时、来源和证据模块的改动见[实测报告](../reports/defense-results.md)。主干原有 SDK 兼容旧版历史，新的序列结果随 alignment.assessment 写入加密证据。界面在研判详情展示概率、阈值和复核建议。
- 资产检查接受可信宿主给出的独立审批策略及离线环境。CLI 支持项目已有的 profile 和结构化 snapshot，示例见 [JSONL](../eval/defense/assets-development.jsonl) 中每行的 input.environment、input.policy。盘点退出码 0 表示全部通过，1 表示存在风险或未知，2 表示输入或预算检查失败。
- SDK 使用 inventory 构建审核结果。宿主按投递顺序登记来源，在摄入时调用 inspectContext。把可信回执查找函数交给 Config.context 或 ProtectedSessionOptions.contextReceipt，快照或输入变化时同步更新。单独运行 CLI 不会自动给所有已启动会话加上这个约束。
- 延迟容忍的场景可在工具准入前使用 AdmissionQueue。队列中没有执行许可，实际执行时仍须核对当时的权限和主体。对交互流量直接逐条调用。EvidenceStore.admitTrace 仅适合单任务的同步、无副作用、可丢弃准备计算，不能在事务回调里派发动作或对外发布临时回执。
- 原始材料和实际操作理由仅进入私有证据。模型分数只是一项顺序证据。没有计划、未获得真实 token 坐标或历史来源缺边时保持未知。

## 启动与复验

使用 Node 24、pnpm 12.10.1。以下命令从仓库根目录执行。每次运行使用新的输出名，避免覆盖以前的证据。

```bash
pnpm install --frozen-lockfile
pnpm inventory profile configs/profile.example.json configs/inventory-policy.example.json
pnpm cases:defense
pnpm eval:behavior sequence-001
pnpm eval:defense development burst dev-burst-001
for split in development validation; do
  pnpm eval:defense "$split" coalesced "$split-queue-001"
  node --single-threaded --max-opt=2 --max-semi-space-size=2 --no-memory-reducer \
    --no-flush-bytecode --import tsx scripts/eval-defense.ts "$split" coalesced "$split-engine-001"
  pnpm eval:defense:quota "$split" "$split-short-001"
done
python3 -B scripts/verify-defense.py development-queue-001 validation-queue-001
python3 -B scripts/verify-defense.py --require-quota development-short-001 validation-short-001
pnpm exec tsx --test tests/defense-core.test.ts tests/behavior-anomaly.test.ts
pnpm a:verify
```

已有权重可直接使用。训练脚本仅需离线 CPU 版本的 PyTorch 和 NumPy。本轮环境 PyTorch 2.15.0+cpu、NumPy 2.5.5。用 `python3 -B scripts/train-behavior.py` 可重新生成权重与跨语言推理校验样本。替换权重后应重新跑模型及运行时评测。

样例生成器只从程序内的虚构业务数据构造输入。四份 JSONL 在 `.runtime/defense/cases`，仓库 [eval/defense](../eval/defense/) 保留同字节样本，按[清单](../eval/defense/manifest.json)核对 SHA-256、数量、输入唯一性、配对和分区。运行结果写到 `.runtime/defense/<输出名>`。summary.json 保留分组分母和门槛，source.json 记录源码摘要，trials.json 和 assets.json 可逐条复查。实验的加密库使用一次性密钥，关闭前验证完整链，只保留脱敏回执和校验结果供跨进程复核。生产环境的持久密钥管理逻辑不变。

`burst` 无间隔，`steady` 每 200 ms 逐条到达并立即处理，`coalesced` 同样到达，交给有界 FIFO 成批唤醒。每条仍单独分析、加密、执行或拒绝。队列长度达到 5 或首项等候约 810 ms 时启动处理，延迟计入排队。该入口适合允许等待的异步工单。交互路径默认不排批。CPU 按单核进程平均值计，另列秒级采样。该参数依赖硬件、负载和批次，满载时不保证相同结果。

硬配额入口要求 Linux cgroup v2 和 systemd 用户作用域。仅为本次测试进程及其子进程创建临时作用域，每秒 1 个任务，4.5% 单核配额，周期 50 ms。启动检查用中英文独立覆盖六类动作，检查失败时不进入计时。开始与结束时均核验 cpu.max。测试包括受限启动阶段并单列其成本，按稳态窗口统计工单响应及 CPU。每个分区仅实际工单就需约 21 分钟，另计受限启动与证据链复核。没有该环境时入口应失败，不能将普通模式输出当作硬限额结果。

完整开发检查若使用已安装的无头 Chromium，需通过 NCC_CHROMIUM 指向二进制。N14_GGUF 指向校验过的本机模型。原有 BGE 组件如需安装，使用 pnpm intent:prepare。GRU 的训练和运行不需要 BGE 模型。

报告中的三组结果分别使用 queue-07（默认批处理）、engine-07（单线程批处理）与 quota-07（50 ms 硬限额）。每组按 dev 和 valid 区分分区。运行器在门槛不满足时退出码为 1，仍保留原始结果。计入启动检查的 512 个请求独立制备，既不改变评分数据，也不更新模型参数。

另测 CPU 亲和性时，在同一硬配额命令前增加 taskset --cpu-list 和本机允许的逻辑核编号。实验时以 79、121 分别运行开发和验证分区。原始硬配额开发重跑目录为 dev-quota-07r，固定核心目录为 dev-pinned-07 和 valid-pinned-07。结果按并行的单进程副本分别计量，不把两份单核配额相加当作一份限额。
