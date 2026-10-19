# 03 源码及配置

源码、策略、配置、评测脚本和依赖锁文件保存在仓库根目录：

- [src](../../../src/)
- [policies](../../../policies/)
- [configs](../../../configs/)
- [scripts](../../../scripts/)
- [eval](../../../eval/)
- [package.json](../../../package.json) 与 [pnpm-lock.yaml](../../../pnpm-lock.yaml)

历史 v197 源码基线提交：`53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`。当前源码对应开发验证 [195349Z](../../../reports/verification-development-20261019T195349Z.json)，通过冻结安装、368 项 TypeScript 测试、11 项归档工具测试、类型检查、构建、26 个模块导入和 CLI help，137 项源码摘要稳定；候选归档的同机清洁部署复现见[报告 03](../../../reports/clean-deployment-development-20261020-03/summary.md)。完整生产隔离、真实模型配对、线上 tokenizer 等价性及冻结盲测仍未通过。
