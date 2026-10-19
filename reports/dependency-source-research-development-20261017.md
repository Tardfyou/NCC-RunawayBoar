# AWS SDK 三个包的来源与许可证材料核查

核对日期：2026-10-17。仅使用 npm registry、AWS 官方 `aws-sdk-js-v3` GitHub 仓库及其公开 Git 元数据。未安装依赖、访问凭据或作法律结论。

| npm 包 | 发布版本 / 时间（UTC） | Registry `dist.integrity`（SHA-512） | 上游声明 |
| --- | --- | --- | --- |
| [`@aws-sdk/credential-provider-http`](https://registry.npmjs.org/%40aws-sdk%2fcredential-provider-http/3.972.76) | `3.972.76` / `2026-10-12T18:40:15.013Z` | `sha512-pnKdh0Br7OJPj+7qKjzgTfDTFW0RhEMKXNDR2jv9CAM4oHuG/4z3hRh8KtutLfpmItuRtDbKBmwWkDqHwwAWXw==` | Apache-2.0 |
| [`@aws-sdk/credential-provider-login`](https://registry.npmjs.org/%40aws-sdk%2fcredential-provider-login/3.972.81) | `3.972.81` / `2026-10-12T18:40:15.620Z` | `sha512-CeQHSbE2CnVdaHIJ/NayRaCecIER+Pm9faUPkmRATO54rCoMTEPSbVieGHzEwvm1dZM2HIs6qQZCznhayNTWJQ==` | Apache-2.0 |
| [`@aws-sdk/nested-clients`](https://registry.npmjs.org/%40aws-sdk%2fnested-clients/3.997.48) | `3.997.48` / `2026-10-12T18:42:01.358Z` | `sha512-B01jdXJtAW/XOiUzGdI2mz67WyEHbGEc9X6Euzw3bjLAa+txTqdZDER4X2FsIEcXzV2ABqudVZ5thali8tCCzQ==` | Apache-2.0 |

## Tarball 与 registry 证据

对三个 registry `.tgz` 分别直接计算 SHA-512，结果与上表 registry SRI 及仓库 [`pnpm-lock.yaml`](../pnpm-lock.yaml) 中对应 integrity 完全一致。因此可固定并复核这些确切 npm tarball 字节。每份 registry 版本记录都有 `dist.signatures`，但 `gitHead` 为空且 `dist.attestations` 为 `null`；npm 官方 attestation 查询 `/-/npm/v1/attestations/<name>@<version>` 对三个版本均返回 HTTP 404。Registry 完整性/签名信息没有给出这些 tarball 的 Git commit 或构建来源证明。

从对应 `.tgz` 的目录清单检查 `LICENSE`、`LICENCE`、`COPYING`、`NOTICE`、`COPYRIGHT` 等文件名，只发现 `package/package.json`，未发现包内许可证正文或通知。三份 tarball 内的 `package.json` 均重复声明版本、`license: Apache-2.0` 及 AWS 官方仓库地址/目录：

- credential-provider-http：`packages-internal/credential-provider-http`
- credential-provider-login：`packages-internal/credential-provider-login`
- nested-clients：`packages/nested-clients`

## GitHub 来源候选

AWS 官方仓库的 [`v3.1150.0` tag](https://github.com/aws/aws-sdk-js-v3/tree/v3.1150.0)解析到 commit [`4c9a334a79b631cc110fb3a1d67695b4c07baf46`](https://github.com/aws/aws-sdk-js-v3/commit/4c9a334a79b631cc110fb3a1d67695b4c07baf46)（2026-10-12 18:16:57Z，提交信息 `Publish v3.1150.0`）。该 tag 的 [`credential-provider-http/package.json`](https://github.com/aws/aws-sdk-js-v3/blob/4c9a334a79b631cc110fb3a1d67695b4c07baf46/packages-internal/credential-provider-http/package.json) 与 [`credential-provider-login/package.json`](https://github.com/aws/aws-sdk-js-v3/blob/4c9a334a79b631cc110fb3a1d67695b4c07baf46/packages-internal/credential-provider-login/package.json)版本分别与两个 npm tarball 一致，且均声明 Apache-2.0。发布时间紧随该 tag，构成可信的**候选**源码版本，但 registry 没有把任一 tarball 绑定到该提交的 `gitHead`/attestation，故不能据此断言产物就是该提交构建。

`v3.1150.0` tag 中未找到 `packages/nested-clients/package.json`；GitHub 官方 contents/raw 查询对该固定 commit 路径返回 404。后续官方 commit [`412d1362e9d60979d3e11e7396e2598872b55773`](https://github.com/aws/aws-sdk-js-v3/commit/412d1362e9d60979d3e11e7396e2598872b55773)（2026-10-16 18:51:17Z）中的 [`packages/nested-clients/package.json`](https://github.com/aws/aws-sdk-js-v3/blob/412d1362e9d60979d3e11e7396e2598872b55773/packages/nested-clients/package.json)声明版本 `3.997.48` 与 Apache-2.0。该提交晚于 npm 发布四天，能确认后续源码树含匹配清单，不能证明它或更早某个提交生成了 10-12 发布的 tarball。

## 许可证文本与未决项

AWS SDK 官方仓库在 `v3.1150.0` commit 根目录提供 Apache License 2.0 全文：[固定版本 LICENSE](https://github.com/aws/aws-sdk-js-v3/blob/4c9a334a79b631cc110fb3a1d67695b4c07baf46/LICENSE)，SHA-256 `edea91454b811f127fbdea3d86f378f6719bd372ed440abf82b232f6fca06c3d`。因此上游仓库有对应许可证文本，但它没有随本次核对的三个 npm tarball 一起出现。本记录不判定上游根文本对这些 tarball 的法律效力或是否满足任何分发义务。

尚未证实的事项：

- 三份 npm tarball 各自对应的准确 Git commit/build workflow；两个 credential-provider 包的 `v3.1150.0` 版本相符源码仅是候选，`nested-clients` 仍没有可证实的发布时来源。
- 包内没有 Apache-2.0 全文或 notice；仅有 SPDX 声明，不能由本记录推导法律合规结论。
- npm registry 的 `dist.signatures` 是 registry metadata 中可见的签名记录；在缺少 provenance statement 的情况下，它不补足到 AWS 源码提交的绑定证据。

所有核查均为只读；本报告是研究记录，不更改现有依赖库存或许可证通知文件。
