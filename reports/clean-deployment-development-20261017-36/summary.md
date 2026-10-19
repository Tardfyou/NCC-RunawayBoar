# 最新源码同机新目录开发部署复现

2026-10-17 完成。[结果](results.json)绑定 [292 项源码验证](../verification-development-20261017T104901Z.json)，`developmentDeploymentPassed=true`。输入归档及逐文件摘要见 [input.json](input.json)，源码归档 SHA-256 为 `586c1be9b8fd20746eadcf121d4e005223fb092c51ffbf10582d460aa19609ad`。

源码解压到新建的临时目录。目录起初没有 `node_modules`、`dist`、`.runtime` 或 `.git`；冻结锁文件离线安装后，dsh、dsh-agent、tree-sitter 和 tree-sitter-bash 均解析到新目录内，未使用原仓库 `node_modules`。源码和解压副本摘要均稳定。

| 实际命令 | 退出码 | 秒 |
|---|---:|---:|
| `pnpm install --frozen-lockfile --offline` | 0 | 1.369 |
| `pnpm run typecheck` | 0 | 3.991 |
| `pnpm test` | 0 | 154.931 |
| `pnpm run build` | 0 | 3.286 |
| `node --input-type=module -e for (const path of ["./dist/src/dsh-plugin.js", "./dist/src/core/index.js", "./dist/src/runtime/host.js", "./dist/src/runtime/session.js", "./dist/src/runtime/sandbox.js", "./dist/src/runtime/http.js", "./dist/src/runtime/mcp.js", "./dist/src/runtime/mcp-proxy.js", "./dist/src/runtime/git.js", "./dist/src/runtime/model.js", "./dist/src/runtime/profile.js", "./dist/src/ingress/memory.js", "./dist/src/ingress/document.js", "./dist/src/ingress/context.js", "./dist/src/evidence/impacts.js", "./dist/src/eval/replay.js", "./dist/src/eval/execution-freeze.js", "./dist/src/eval/corpus.js", "./dist/src/eval/corpus-freeze.js", "./dist/src/eval/detection.js", "./dist/src/eval/performance.js", "./dist/src/report/report.js"]) { await import(path); console.log("imported", path) }` | 0 | 0.241 |


测试输出保存在 [command-2.json](command-2.json)，结果为 292 项通过、0 失败；五条命令的原始输出分别保存在 `command-0.json` 至 `command-4.json`。

此复现共用同一操作系统、系统工具、浏览器和已有 pnpm 内容寻址缓存；安装未访问网络，不是新机器、全新操作系统或完整生产配置部署。未发起真实模型请求，也未运行真人批准。`cleanProductionDeploymentAccepted`、`competitionAcceptancePassed` 和 `finalSubmissionBundle` 均为 `false`。
