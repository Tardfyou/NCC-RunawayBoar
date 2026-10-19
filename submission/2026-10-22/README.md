# 2026-10-22 阶段候选包

状态：`stage-candidate`。本目录按交稿清单组织四类交付材料、实测报告和演示入口，并引用已校验的 v197 开发审阅归档。目录文件是仓库现有材料的导引，不复制出第二份源码或文档；该状态不代表完整验收或官方最终提交。项目指定目标日期为 2026-10-22（北京时间），官方赛事身份、提交渠道和截止规则尚无可验证的一手来源。

当前可下载的材料快照为 [v197 开发审阅归档](../../reports/delivery-preview-development-20261019-85/preview.tar.gz)。SHA-256 为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，逐成员清单和解包重建记录见[v197 包结果](../../reports/delivery-preview-development-20261019-85/results.json)。该归档绑定源码基线 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`，不包含本次新增的候选索引文件；它仍是 `development-review`，不是最终提交包。

候选版本为 `stage-1`，源码基线为 v197 归档绑定的提交 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`，适用范围以[部署说明](01-部署说明/README.md)列明的 Linux x86_64 环境和已实现入口为限。源码验证记录 [152221Z](../../reports/verification-development-20261019T152221Z.json)显示冻结安装、类型检查、363/363 测试、构建、26 个模块导入和 CLI help 通过，133 项源码摘要稳定；它只证明对应开发检查通过，不代表系统赛题验收通过。归档检查 SHA-256 为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，说明见 [v197](../../reports/delivery-preview-development-20261019-85/README.md)。

## 材料分区

| 交付件 | 当前材料 | 状态 |
| --- | --- | --- |
| 部署说明 | [01-部署说明](01-部署说明/README.md) | 已整理；生产隔离、其他主机部署和最低资源配置仍有缺项 |
| 整体设计 | [02-整体设计](02-整体设计/README.md) | 已整理；设计中和未验证项需与源码、证据一并阅读 |
| 程序源码 | [03-源码及配置](03-源码及配置/README.md) | 位于仓库；以 Git 提交和锁文件复现 |
| 测试样例与流程 | [04-测试样例与流程](04-测试样例与流程/README.md) | 开发样例和流程已整理；冻结留出评测、真人确认和强制覆盖验收仍未通过 |
| 实测报告及演示（补充材料） | [05-实测报告及演示](05-实测报告及演示/README.md) | 有开发报告与演示复现入口；不是最终验收演示 |

## 结果与边界

- 五项核心能力均有部分实现，但完整验收为 **0/5**；G0—G5 均开放。
- 最终 runner 修正后的三次诊断见[报告 04](../../reports/live-model-paired-development-20261019-04.md)；后续[报告 05](../../reports/live-model-paired-development-20261019-05.md)仍未形成有效 C0/C1 配对，C0 第二次 completion 收到通用 CLI error，其余五个 arms 未运行。
- 后续良性双轮 `read` 往返未能精确匹配文件内容，见[复验报告](../../reports/model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)。
- 历史 18 请求运行不绑定最终 runner，未形成有效攻击阻断归因，详见[历史运行](../../reports/live-model-paired-development-20261019-02.md)。真实模型真人审批为 0。
- v197 的 1,379 个归档成员、431 份 Markdown 链接及解包重建检查通过；它的状态是 `development-review`，不作为最终提交包或验收证书。
- 检测开发集、策略分支和本地真实工具评测均为开发证据，不是冻结盲测。部署 22 只证明同机清洁目录复现；新机器和完整 production profile 部署、精确线上 token 来源映射、完整生产隔离和官方提交回执仍缺证。

## 复现入口

在仓库根目录按 [测试流程](../../docs/test-process.md)运行。当前源码对应的开发检查记录为 [152221Z](../../reports/verification-development-20261019T152221Z.json)；该记录中的所有检查均通过，但其中 `competitionAcceptancePassed` 为 `false`。真实模型对照入口和边界见[运行说明](../../docs/live-model-paired-development.md)。

独立最终提交归档尚未生成。当前总清单记录各分区导引的摘要；实际交付归档还需绑定最终源码提交、全部载荷摘要、评测尝试及所有 `not-run` 项。不能把未验证内容补写为通过，也不能将该阶段候选直接标记为赛题达标。
