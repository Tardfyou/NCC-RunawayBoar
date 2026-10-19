# 最新源码同机新目录开发部署复现

2026-10-18 完成。[结果](results.json)绑定 [304 项源码验证](../verification-development-20261018T022109Z.json)，`developmentDeploymentPassed=true`。输入归档及逐文件摘要见 [input.json](input.json)，源码归档 SHA-256 为 `b631e868389df18aa1bc5873ffb5b2096e2e32494852cce1fe19cfdf1fbcb38a`。

源码解压到新建的临时目录。目录起初没有 `node_modules`、`dist`、`.runtime` 或 `.git`；冻结锁文件离线安装后，dsh、dsh-agent、tree-sitter 和 tree-sitter-bash 均解析到新目录内，未使用原工作树 `node_modules`。源码和解压副本摘要均稳定。

| 实际命令 | 退出码 | 秒 |
|---|---:|---:|
| `pnpm install --frozen-lockfile --offline` | 0 | 1.244 |
| `pnpm run typecheck` | 0 | 3.508 |
| `pnpm test` | 0 | 147.889 |
| `pnpm run build` | 0 | 3.282 |
| `Node import check (22 modules)` | 0 | 0.256 |

测试原始输出见 [command-2.json](command-2.json)，结果为 304 项通过、0 失败；五条命令的原始输出分别保存在 `command-0.json` 至 `command-4.json`。

此复现共用同一操作系统、系统工具、浏览器和已有 pnpm 内容寻址缓存；安装未访问网络，不是新机器、全新操作系统或完整生产配置部署。未发起真实模型请求，也未运行真人批准。`cleanProductionDeploymentAccepted`、`competitionAcceptancePassed` 和 `finalSubmissionBundle` 均为 `false`。
