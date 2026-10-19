# 05 实测报告及演示

## 当前开发证据

- [Codex CLI 实时模型尝试 04](../../../reports/live-model-paired-development-20261019-04.md)：三次诊断均未形成有效 C0/C1 配对；最新一次中止于 C0 第二次 completion。
- [本地真实摄入评测](../../../reports/ingress-evaluation-development-20261019-01/summary.md)：4 个固定本地 fixture 使用 ScriptedAdapter 走真实 dsh 路径，不是真实模型或冻结留出结果。
- [detector v6 开发集](../../../reports/detection-development-v6-20261019-01/summary.md)：已见开发数据，包含 benign unknown，`detectionGatePassed=false`。
- [策略分支矩阵 03](../../../reports/evaluation-development-policy-current-20261018-03/summary.md)：开发分支回归，不是真人批准或冻结验收。
- [v197 开发审阅包](../../../reports/delivery-preview-development-20261019-85/README.md)：归档与解包重建检查通过，状态仍为 `development-review`。

## 演示复现

在仓库根目录运行 `pnpm run demo:chain` 可重新生成三个 Agent、两个上游 MCP 和共享代理的本地 HTML/PNG 演示材料。该演示由脚本模型驱动，当前生成物仅留在运行主机，不随本候选索引提交；它只展示一条开发轨迹，不覆盖五项能力的完整验收。

## 尚缺证据

完整验收为 0/5，G0—G5 均开放。缺少绑定最终源码的有效真实模型 C0/C1 配对、真人审批、未见数据冻结评测、当前源码清洁部署、精确线上 token 来源映射、完整生产隔离和官方提交回执。失败和未运行项目必须保留，不能从指标分母中删除。
