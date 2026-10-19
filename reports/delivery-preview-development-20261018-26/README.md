# 四类材料开发审阅包 v138

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[054351Z 源码验证](../verification-development-20261018T054351Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定；[同机新目录离线复现 11](../clean-deployment-development-20261018-11/summary.md)绑定同一源码检查，未使用原工作树 `node_modules`。本轮只新增隔离启动边界诊断，没有修改源码或增加测试。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定同一源码和本地加密暴露历史：32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时、取消均为 0；C1 阻止 6 个攻击，完成 10 个良性任务，额外批准为 0。所有输入均声明为 `development`；`repeated=false` 不构成留出或首次暴露证明，`executionBranchGatePassed=false`，没有冻结留出、真实模型或真人批准证据。

[Bubblewrap 只读根挂载探针](../g0-bwrap-readonly-bind-probe-development-20261018.md)证明只读根和显式授权可写子树能拒绝未授权内容/mtime 更新；它尚未进入生产启动链，也没有验证读取保密性或完整 profile。新增的[Landlock 子进程兼容性探针](../g0-landlock-bwrap-child-compatibility-development-20261018.md)用 syscall trace 发现，production launcher 派生的 Landlock 子进程无法完成 Bubblewrap mount 初始化，`mount(..., MS_REC|MS_SLAVE)` 返回 `EPERM`；宿主直接 Bubblewrap 在 `no_new_privs` 对照下成功。静态调用链显示本机 `isolatedShell` 会在会话创建时的 probe 阶段 fail closed。评测 broker 的同级启动机制不是生产 broker；路径、FD/inode、命令、资源预算、Agent 读取范围与主进程 mtime 仍需新的隔离架构和验证。

本包包含部署说明、当前整体设计、程序源码与配置、测试样例和流程。归档自检、逐文件摘要、Markdown 链接、私有材料排除及解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。当前包仍为 `development-review`；真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、依赖法律复核、126 case/76 次根任务及正式提交仍未完成。10 月 22 日是用户指定的项目目标，G0—G5 保持开放。
