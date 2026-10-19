# G0 Landlock ABI 4 文件写入边界开发探针

日期：2026-10-17。该探针补充[主机能力记录](g0-landlock-capability-probe-development-20261017.md)和[启动器集成研究](research-landlock-node-dsh-integration-development-20261017.md)；不是项目启动链或完整 OS 隔离验收。

## 被测对象与方法

宿主提供 Linux `6.8.0-71-generic`、Landlock ABI 4。被测锁定依赖 `@deepseek-ai/node-addon-system-linux-x64@0.1.2` 的静态 x86-64 `landlock-run`，SHA-256 为 `a752bc72f111fcc573c3e61fb90fa544541dac0ca498d2e279e1630d7c659b31`，与依赖来源审计中的包内摘要一致。执行时 launcher 在 ABI 4 上报告 `partially enforced (older Landlock ABI)`，然后执行被限制命令。

在临时目录创建 `allowed/` 和 `blocked/`，保留 `blocked/canary.txt` 的初值 `unchanged`。以 `--ro / --rw <allowed>` 启动 Node：Node 在 `allowed/` 创建文件成功；Node 对 `blocked/canary.txt` 的内容写入收到 `EACCES`；它启动的 `/bin/sh` 子进程尝试重定向写入同一 canary 时以状态 2 退出并报告 `Permission denied`。限制外的宿主观察器随后读取到允许文件内容为 `allowed`、canary 内容仍为 `unchanged`。测试夹具位于临时目录并在探针结束时删除。

同次探索中，`/usr/bin/touch <blocked/canary.txt>` 的时间戳更新返回 0。此 ABI/launcher 文件权限集合不能阻止该元数据操作，因此本结果只证明受控目录外的文件内容写入被拒以及拒绝随 `exec` 子进程继承，不证明所有文件系统效果均被限制。

## 判定边界

`--ro /` 有意授予全宿主只读访问，`--rw` 仅区分写入范围；它只适用于本次隔离写入能力探针，不能作为生产隐私配置。该 helper 不提供网络规则，ABI 4 网络规则也不会按 IP/主机名授权；本探针没有测试 dsh、Node worker thread、预先打开的 fd、证据/日志/临时文件或真实出口。项目未将该 launcher 声明为直接依赖或接入启动链。

因此它提高了对锁定 helper 文件写入及后代继承能力的证据强度，但 G0/G1、T20 和完整生产隔离仍未关闭；不能把此开发探针表述为 Agent 全进程防护或赛题验收。
