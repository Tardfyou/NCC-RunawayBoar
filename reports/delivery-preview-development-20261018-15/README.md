# 四类材料开发审阅包 v127

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[044033Z 源码验证](../verification-development-20261018T044033Z.json)：冻结安装、类型检查、308/308 测试、构建和 24 个构建模块导入通过，113 个输入摘要稳定；[同机新目录离线复现 09](../clean-deployment-development-20261018-09/summary.md)绑定同一检查，并在解压副本完成编译版 `pnpm start --help`。部署复用了同机系统工具和 pnpm 内容缓存。

生产 CLI 的 `start` 和 bin 入口由 Landlock helper 在 Node 启动前施加 profile 派生文件系统规则。主线程、Worker 与子进程的未授权 canary 内容读写被拒，授权根搬移后启动命令失败。proc 只读授权已限于受限进程的 `/proc/self`；定向回归确认自身状态文件可读、同 UID 宿主测试进程的 `cmdline` 不可读。ABI 4 仍报告 `partial`，不限制网络；此前探针观察到未授权路径的 mtime 可更新。完整文件系统和网络隔离、动态挂载及程序化 `ProtectedSession` 调用方仍未验证。

[当前策略矩阵](../evaluation-development-policy-current-20261018-01/summary.md)完成 32/32 次运行，15/15 个显式分支均有同版回执；这是重复开发运行，不是冻结留出、真实模型或真人批准证据。检测开发目录仍为 84 个攻击、25 个良性样本；良性分层冲突与覆盖差距未裁决，本包没有改动标签或配额。

本包包含部署说明、当前整体设计、程序源码与配置、测试样例和流程。归档自检、逐文件摘要、Markdown 链接和私有材料排除结果记录在本目录的 `results.json`；解包后的 builder 重建检查记录在 `extracted-rebuild-check.json`。复现入口见 [procedure.py](procedure.py) 和 [rebuild-extracted.py](rebuild-extracted.py)。

真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、许可证复核和官方提交回执仍缺证；10 月 22 日是用户指定项目目标，G0—G5 继续开放。本包不是最终提交。
