# 九个依赖许可文本缺口的一手来源增量核查

复核日期：2026-10-18。此报告补充[前次一手来源复核](dependency-license-primary-followup-development-20261018.md)，只记录第一方发布资产、目录清单、版本元数据及其摘要，不作许可适用、兼容性、合规性或法律结论。没有重做前次报告中九份 npm tarball 的 SRI 比对；本轮目标是核实是否存在新的发布构建绑定或可归档的精确包级 LICENSE/NOTICE。

## 新发现

### AWS SDK 三包

AWS SDK JS v3 的 GitHub Release [`v3.1150.0`](https://github.com/aws/aws-sdk-js-v3/releases/tag/v3.1150.0) 于 2026-10-12 发布。GitHub Release API 列出唯一附件 [`assets-3.1150.0.zip`](https://github.com/aws/aws-sdk-js-v3/releases/download/v3.1150.0/assets-3.1150.0.zip)，大小 5,326 字节，API 摘要为 SHA-256 `971921bfe57beac0de08fb7d1c875a523f0efad40aff03fc41e191efcf4eb2f8`；下载文件实算摘要相同。该 ZIP 只有 `updated-packages.md`，其逐项列出 `@aws-sdk/credential-provider-http@3.972.76`、`@aws-sdk/credential-provider-login@3.972.81` 和 `@aws-sdk/nested-clients@3.997.48`，链接至该 tag 下相应 changelog。三个 changelog 的版本标题也各记为 2026-10-12。

这是将三个包的精确版本关联至该 AWS 聚合 release 的第一方发布清单；附件不含 npm tarball、tarball SRI 或可与目标 tarball 比对的包文件，故未补足发布构建绑定。固定 tag 下三个包目录的 GitHub API 内容清单分别为 [`credential-provider-http`](https://api.github.com/repos/aws/aws-sdk-js-v3/contents/packages-internal/credential-provider-http?ref=4c9a334a79b631cc110fb3a1d67695b4c07baf46)、[`credential-provider-login`](https://api.github.com/repos/aws/aws-sdk-js-v3/contents/packages-internal/credential-provider-login?ref=4c9a334a79b631cc110fb3a1d67695b4c07baf46) 和 [`nested-clients`](https://api.github.com/repos/aws/aws-sdk-js-v3/contents/packages-internal/nested-clients?ref=4c9a334a79b631cc110fb3a1d67695b4c07baf46)。这些清单中均没有 `LICENSE`、`NOTICE` 或 `COPYING`；已见项目为 changelog、README、package.json、源码及配置文件。前次报告中的根 LICENSE 候选、包清单差异及缺少发布 attestations 等限制不变。

### sharp-libvips

GitHub Release [`v1.3.4`](https://github.com/lovell/sharp-libvips/releases/tag/v1.3.4) 于 2026-09-27 发布唯一附件 [`npm-workspace.tar.xz`](https://github.com/lovell/sharp-libvips/releases/download/v1.3.4/npm-workspace.tar.xz)，大小 86,852,556 字节。Release API 给出的 SHA-256 为 `a40fc59e3aa3635177613fa63f29ceecb28b5ad99e7919def47a61f6ca06f0ee`，下载文件实算值相同。第一方 Actions [run 36315646015](https://github.com/lovell/sharp-libvips/actions/runs/36315646015) 是对 tag `v1.3.4`、提交 `ebb95f8add54eee8bed840e3fb587e4cbec857d7` 的成功 CI；其中 `populate-and-publish-npm-workspace` 作业成功执行 `Populate npm workspace`、`Create npm workspace tarball`、`Create GitHub release for tag` 和 `Publish npm packages` 步骤。

从官方 workspace 附件解出的 `linux-x64/package.json` 明确标为 `@img/sharp-libvips-linux-x64@1.3.4`，许可字段为 `LGPL-3.0-or-later`，`files` 字段为 `lib` 与 `versions.json`。在该目录执行 `npm pack --ignore-scripts`（本机 npm `11.16.0`）生成的六文件 tarball，SHA-256 为 `e371cb713fc8822c96a0d3fb60a3d092799d0aefab6d7f1fb3b72d8d75f1d109`，SRI 为 `sha512-GJ//SSXbnwSDes02umB3nDJLFcQzw8a18V8fyhqr6tV515tOEMdImjjxj1AoafMRz56F3PHgftnj1QEKSU1zkw==`，与前次报告记录的 registry `dist.integrity` 逐字相同。这证明目标 npm tarball 可从第一方 release workspace 资产逐字节重建，补足了来源到制品内容的强关联；它记录的是本轮独立重建，不声称获取到了原始 CI 上传的 `.tgz`。

官方 workspace 资产内 `linux-x64` 目录有 README、package.json、`lib` 和 `versions.json`，没有 `LICENSE`、`NOTICE`、`COPYING` 或 `THIRD-PARTY-NOTICES`。整个 workspace 中出现的 `THIRD-PARTY-NOTICES.md` 位于 `dev` 和 `dev-wasm32`，不是目标 `linux-x64` 包目录；npm 重建 tarball同样没有许可文本文件。前次报告记载的仓库根 `LICENSE` 标题为 Apache License 2.0，而目标包清单标识为 LGPL；本报告只新增可重建性证据，不解释该差异。

### proxy-agent-negotiate

GitHub Release [`proxy-agent-negotiate@1.1.0`](https://github.com/TooTallNate/proxy-agents/releases/tag/proxy-agent-negotiate%401.1.0) 于 2026-06-08 16:47:50 UTC 发布，release body 记录 1.1.0 的改动，附件列表为空。第一方 Git tag [`proxy-agent-negotiate@1.1.0`](https://api.github.com/repos/TooTallNate/proxy-agents/git/refs/tags/proxy-agent-negotiate%401.1.0) 是指向提交 `b7e5f7ccce1a3ac5b339cc4c587974e8989cbc16` 的 annotated tag，与前次报告中的 npm provenance 源码提交一致。

GitHub Actions [run 26354995994](https://github.com/TooTallNate/proxy-agents/actions/runs/26354995994) 的最新第 4 次尝试使用该提交，Release 作业以 success 结束；固定提交中的 [release workflow](https://raw.githubusercontent.com/TooTallNate/proxy-agents/b7e5f7ccce1a3ac5b339cc4c587974e8989cbc16/.github/workflows/release.yml) 配置 Changesets 发布命令 `pnpm ci:publish`。版本 tag、release 时间与成功作业构成额外的第一方发布记录，但 release 没有附件或包摘要；精确 tarball 的 digest 绑定仍依赖前次报告记录的 npm SLSA provenance。固定提交的 [`packages/negotiate`](https://api.github.com/repos/TooTallNate/proxy-agents/contents/packages/negotiate?ref=b7e5f7ccce1a3ac5b339cc4c587974e8989cbc16) 内容清单只有 changelog、README、package.json、源码和 TypeScript 配置，不含 `LICENSE`、`NOTICE` 或 `COPYING`。

## 四个 gitHead 包的阴性结果

本轮查询了各 GitHub 仓库针对发布版本 tag 的 Release API。`brotli@1.3.3`、`dfa@1.2.0` 的查询在 GitHub 重定向到规范仓库后返回 404；`data-uri-to-buffer@4.0.1`、`fontkit@2.0.4` 的查询直接返回 404。可复核入口分别为 [`brotli`](https://api.github.com/repos/devongovett/brotli.js/releases/tags/v1.3.3)、[`data-uri-to-buffer`](https://api.github.com/repos/TooTallNate/node-data-uri-to-buffer/releases/tags/v4.0.1)、[`dfa`](https://api.github.com/repos/devongovett/dfa/releases/tags/v1.2.0) 和 [`fontkit`](https://api.github.com/repos/foliojs/fontkit/releases/tags/v2.0.4)。因此没有从这些版本对应的 GitHub Release 附件或 release 页面得到新构建绑定或包级许可正文。此结果只说明所查询的 release-tag endpoint 没有 Release 对象，不代表仓库不存在 Git tag；前次报告中的精确 `gitHead`、源码提交、归档和 manifest 证据保持原样。

## 结果

本轮新增一项强关联证据：`@img/sharp-libvips-linux-x64@1.3.4` 可由精确的官方 GitHub release workspace 附件重建为与 registry SRI 完全相同的 tarball；这没有带来该包的 LICENSE/NOTICE 正文。AWS 的 release 附件确认三包精确版本属于 v3.1150.0 更新清单，但不含包制品或摘要。proxy 的版本 tag 指向其 provenance 中的源码提交，且对应发布作业成功，但 GitHub release 没有包附件。其余四个 `gitHead` 包未发现对应版本 GitHub Release。除 sharp 制品重建关联外，本轮没有发现可补入九个目标包目录的许可正文；前次报告中尚未关闭的其他证据缺口仍待处理。
