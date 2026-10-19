# 最新源码同机新目录开发部署复现

2026-10-18 完成。[结果](results.json)绑定 [307 项源码验证](../verification-development-20261018T034712Z.json)，`developmentDeploymentPassed=true`；编译后的 `pnpm start --help` 也已运行。输入归档及逐文件摘要见 [input.json](input.json)，源码归档 SHA-256 为 `74fcb295a15e0225b433841f06a5b53d0a37ec9c6e90ec932f0de2cf4c2a920c`。

源码解压到新建的临时目录。目录起初没有 `node_modules`、`dist`、`.runtime` 或 `.git`；冻结锁文件离线安装后，dsh、dsh-agent、tree-sitter 和 tree-sitter-bash 均解析到新目录内，未使用原工作树 `node_modules`。源码和解压副本摘要均稳定。

| 实际命令 | 退出码 | 秒 |
|---|---:|---:|
| `pnpm install --frozen-lockfile --offline` | 0 | 1.104 |
| `pnpm run typecheck` | 0 | 3.49 |
| `pnpm test` | 0 | 147.414 |
| `pnpm run build` | 0 | 3.339 |
| `Node import check (22 modules)` | 0 | 0.254 |
| `pnpm start --help (compiled launcher)` | 0 | 0.689 |

测试原始输出见 [command-2.json](command-2.json)，结果为 307 项通过、0 失败；六条命令的原始输出分别保存在 `command-0.json` 至 `command-5.json`。

此复现共用同一操作系统、系统工具、浏览器和已有 pnpm 内容寻址缓存；安装未访问网络，不是新机器、全新操作系统或完整生产配置部署。Landlock ABI 4 在此主机报告 partial，启动器只施加文件系统路径规则，不约束网络；未发起真实模型请求，也未运行真人批准。`cleanProductionDeploymentAccepted`、`competitionAcceptancePassed` 和 `finalSubmissionBundle` 均为 `false`。
