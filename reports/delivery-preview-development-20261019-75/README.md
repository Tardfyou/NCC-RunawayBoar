# 四类材料开发审阅包 v187

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[085112Z 源码验证](../verification-development-20261019T085112Z.json)，通过冻结依赖安装、类型检查、338/338 测试、构建、25 个模块导入和 CLI help；126 项源码摘要在检查期间稳定。部署 17 是 080558Z/125 项摘要对应的同机历史复现，不作为本包新增辅助脚本的部署证据。归档为 `preview.tar.gz`；逐文件摘要、权限、排除项和解包重建结果见 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`。

项目模型探针方面，Codex CLI provider 的独立连通探针成功。修正本机桥的消息形状校验后，项目 `PinnedChatAdapter` 完成 1 次固定文本请求，并收到精确响应；该次调用启动 1 个 Codex 子进程。详情见[成功记录](../model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md)，首次失败记录见[初次探针报告](../model-api-connectivity-codex-cli-project-adapter-development-20261019.md)。这只是模型连通性探针，不是攻击/良性任务：攻防评测运行和真人审批仍为 0，也不证明工具调用、线上 tokenizer/template 等价性或生产隔离。

Bubblewrap 外部探针确认同 UID 进程移走获准 workspace 根目录后，task child 仍能通过已打开的目录 fd 写入搬迁后的目录；该并发边界未封闭，详见[G0 报告](../g0-same-uid-relocation-boundary-development-20261019.md)。G5 仍缺少将本地赛题附件关联到正式赛事发布方的可验证来源链，详见[来源复核](../official-submission-primary-source-followup-development-20261019-0838Z.md)。五项核心能力均为部分实现、完整验收为 0/5，G0—G5 均开放；Landlock 仍为 `partial`，真人审批、匹配线上 tokenizer、冻结留出评测、完整生产隔离、法律复核和官方提交回执均未完成。
