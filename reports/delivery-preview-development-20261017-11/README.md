# 四类材料开发审阅包 v11

该目录的 `procedure.py` 按明确白名单收集源码、锁文件、策略/配置、样例、部署说明、[当前整体设计](../../docs/overall-design-current.md)、[测试流程](../../docs/test-process.md)、公开证据引用闭包和实际依赖许可证通知，并打包逐文件 SHA-256 清单。输出使用独立的新目录；v10 保留为绑定 269 项源码检查和部署 08 的历史审阅包。

源码依据为 [272 项源码绑定全量复验](../verification-development-20261017T014103Z.json)、[当前源码同机新目录复现](../clean-deployment-development-20261017-09/summary.md)、[目标符号链接 C0/C1 开发对照](../evaluation-development-symlink-race-01/summary.md)、[父目录 rename 后 symlink 读取 C0/C1 对照](../evaluation-development-parent-symlink-race-01/summary.md)及[15/15 明确分支历史开发回归](../evaluation-development-20261016-branches-11-frozen/summary.md)。105 个源码/测试/配置摘要稳定，上游固定且干净。

provider 入口矩阵对目标和父目录 symlink 替换覆盖 9 个原生文件 API；文本读取拒绝全文件 NUL，文本读、流读和编辑将输入限制为 16 MiB，超限返回 `FS_TOO_LARGE`。JSON 键/值字符串 finding 逐字符映射到原始 UTF-8 字节；规范化 JSON 聚合 finding 经登记和恢复校验后，保守映射到原始文件全文。字段 finding 保持更精细的字节区间，全文范围不代表字段级定位。重复键、孤立代理项和无法无损定位的 JSON 保持 unknown；匹配 tokenizer 的 token 坐标仍未实现。目标 symlink、hardlink 和父目录 rename C0/C1 样本均为已见开发回归。部署 09 在新目录离线冻结安装并通过 272 项测试、类型检查、构建与 22 个模块导入；复用同机系统工具和 pnpm 内容缓存，不代表新机器或完整生产部署。mount 替换未验证。

包内四类材料包括部署说明、当前整体设计、程序源码与策略/配置、测试样例和复现流程。包排除私有密钥、运行证据库和 `node_modules`，但不改变这些限制：没有真实自主模型、真人批准、完整生产隔离/来源/绕过/故障验收。许可证库存有 554 个实际安装包和 vendored pypdf；21 个包缺根通知，项目许可证未声明，法律复核未完成。G0—G5 未关闭，126/76 原目标与 2026-10-22 截止保持不变；此包是 `development-review`，不是最终提交包或验收通过证书。

归档内另有 `DELIVERY-README.md` 和 `PACKAGE-MANIFEST.json`。清单列出全部有效载荷的字节数、模式和摘要，自身不递归纳入自身摘要，由归档 SHA-256 覆盖。构建程序重新解压并核对成员类型/路径/摘要/模式及项目 Markdown 链接，拒绝路径逃逸、重复成员、链接与私有控制文件。
