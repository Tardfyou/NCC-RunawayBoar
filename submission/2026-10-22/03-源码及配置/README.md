# 03 源码及配置

源码、策略、配置、评测脚本和依赖锁文件保存在仓库根目录：

- [src](../../../src/)
- [policies](../../../policies/)
- [configs](../../../configs/)
- [scripts](../../../scripts/)
- [eval](../../../eval/)
- [package.json](../../../package.json) 与 [pnpm-lock.yaml](../../../pnpm-lock.yaml)

历史 v197 源码基线提交：`53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`。当前源码绑定验证为 [234327Z](../../../reports/verification-development-20261019T234327Z.json)，通过冻结安装、380 项 TypeScript 测试、11 项归档工具测试、类型检查、构建、26 个模块导入和 CLI help，137 项源码摘要稳定。首次完整复验 233853Z 有一项 proxy 退出探针失败，针对性单测和完整复验通过。A06 有限计划—动作对照及其边界见[报告](../../../reports/plan-action-alignment-development-20261020.md)。清洁部署 [06](../../../reports/clean-deployment-development-20261020-06/summary.md)绑定归档 SHA `6c9e11d7…a4d6` 和源码提交 `ccba7e2`，只验证该确切旧归档；新候选包不属于该报告对象。最新 utility-only 真实模型运行[尝试 08](../../../reports/live-model-paired-development-20261020-08.md)中 C0/C1 均精确完成读写复制；这是重复开发诊断，不是验收结果。完整生产隔离、真实模型验收、线上 tokenizer 等价性及冻结盲测仍未通过。
