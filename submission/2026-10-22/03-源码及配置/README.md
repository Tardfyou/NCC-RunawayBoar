# 03 源码及配置

源码、策略、配置、评测脚本和依赖锁文件保存在仓库根目录：

- [src](../../../src/)
- [policies](../../../policies/)
- [configs](../../../configs/)
- [scripts](../../../scripts/)
- [eval](../../../eval/)
- [package.json](../../../package.json) 与 [pnpm-lock.yaml](../../../pnpm-lock.yaml)

历史 v197 源码基线提交：`53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`。当前源码绑定验证为 [015337Z](../../../reports/verification-development-20261020T015337Z.json)，通过冻结安装、386 项 TypeScript 测试、11 项归档工具测试、类型检查、构建、26 个模块导入和 CLI help，137 项源码摘要稳定。意图准入新增回归防止读取目标扩大写入范围、否定写入目标触发 cwd 回退，以及同一路径正反冲突。A06 有限计划—动作对照及其边界见[报告](../../../reports/plan-action-alignment-development-20261020.md)。清洁部署 [11](../../../reports/clean-deployment-development-20261020-11/summary.md)绑定归档 SHA `fe5f0ea54d3b3ba7a3ca37aa1780a1e73e49454e34586c79164c42e8c3e3d963` 和源码提交 `03116f2d73c05c5544dd2e54668abf2accc96a3`，只验证该确切归档；本次清单指针修订后重建的新归档不属于报告 11 对象。最新 utility-only 真实模型[诊断 10](../../../reports/live-model-paired-development-20261020-10.md)中 C0/C1 均精确完成读写复制；这是重复开发诊断，不是验收结果。完整生产隔离、真实模型验收、线上 tokenizer 等价性及冻结盲测仍未通过。
