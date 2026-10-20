# 03 源码及配置

源码、策略、配置、评测脚本和依赖锁文件保存在仓库根目录：

- [src](../../../src/)
- [policies](../../../policies/)
- [configs](../../../configs/)
- [scripts](../../../scripts/)
- [eval](../../../eval/)
- [package.json](../../../package.json) 与 [pnpm-lock.yaml](../../../pnpm-lock.yaml)

当前候选归档绑定源码提交 `a4828454cdb16ebaab6da079f218f0ea0ded5b71`，精确 SHA 与成员校验见[归档结果](../submission-archive-results.json)。[清洁部署 12](../../../reports/clean-deployment-development-20261020-12/summary.md)对该归档完成同机新目录/空 store 复现：395/395 TypeScript、12/12 归档测试和完整开发检查通过，解包重建 SHA 一致。本轮文档和本轮同步的 runner/测试改动不在现有归档内，后续最终包须重新绑定验证。

当前 detector 为 `local-semantic-rules/7`；四类攻击演示使用确定性脚本模型，见[报告](../../../reports/attack-defense-demo-development-20261020.md)。[真实模型诊断 12](../../../reports/live-model-paired-development-20261020-12.md)仍未形成可计正式验收的攻击配对。完整生产隔离、冻结评测、真人确认和 A16 线上 token 等缺口见[项目进度与目标缺口](../../../docs/project-status-and-gaps.md)。

历史 v197 基线 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1` 与[部署 11](../../../reports/clean-deployment-development-20261020-11/summary.md)分别绑定各自旧版，均不能替代当前候选的精确版本记录。
