# 03 源码及配置

源码、策略、配置、评测脚本和依赖锁文件保存在仓库根目录：

- [src](../../../src/)
- [policies](../../../policies/)
- [configs](../../../configs/)
- [scripts](../../../scripts/)
- [eval](../../../eval/)
- [package.json](../../../package.json) 与 [pnpm-lock.yaml](../../../pnpm-lock.yaml)

历史 v197 源码基线提交：`53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`。当前源码绑定验证为 [032119Z](../../../reports/verification-development-20261020T032119Z.json)，通过冻结安装、387 项 TypeScript 测试、11 项归档工具测试、类型检查、构建、26 个模块导入和 CLI help，138 项源码摘要稳定。A06 有限计划—动作对照及其边界见[报告](../../../reports/plan-action-alignment-development-20261020.md)。四类攻击防护演示由确定性脚本适配器驱动，结果见[报告](../../../reports/attack-defense-demo-development-20261020.md)。清洁部署 [11](../../../reports/clean-deployment-development-20261020-11/summary.md)绑定旧归档 SHA `fe5f0ea54d3b3ba7a3ca37aa1780a1e73e49454e34586c79164c42e8c3e3d963` 和源码提交 `03116f2d73c05c5544dd2e54668abf2accc96a3`，只验证该确切归档；本轮新归档尚未做清洁部署复现。完整生产隔离、真实模型验收、线上 tokenizer 等价性及冻结盲测仍未通过。
