# 依赖许可证通知复核

复核日期：2026-10-17。依据为已安装依赖清单、锁文件和当前安装目录。范围是清单中的 554 个已安装包记录；不涵盖锁文件中未安装的平台可选包。

## 复核方法与结果

原清单的锁文件 SHA-256 与当前 `pnpm-lock.yaml` 一致；21 个缺根通知包的 `package.json` 摘要也均与原清单一致。对 554 个已安装 npm 包目录按最多 8 层递归检查文件名中的 `license`、`licence`、`copying`、`notice` 或 `copyright`，跳过嵌套 `node_modules`、`.git` 以及代码/元数据文件。发现 40 份原始子目录通知，分布在 8 个包；每份均逐字节复制。由安装树直接收集的通知共 585 份（原 545 份根通知加 40 份嵌套文件）。

另从可核实的对应源码来源补入 11 份许可证文本：7 份锚定 npm 版本的 `gitHead`，2 份锚定 pi 1.2.0 发布标签对应提交，1 份来自与 Koffi 平台包同版本、同仓库、同 SPDX 声明的 Koffi 包，1 份来自与 Inspector 包版本、名称和 SPDX 声明一致的固定 dsh 源码检出。每个来源 URL/提交或同版本来源、SHA-256 和字节数记录在[依赖清单](dependency-inventory-development-20261016-01/inventory.json)的 `supplementalSourceNotices`。这些文本不在对应安装包根目录中；包自身清单仍如实标为缺根。npm 包关联通知副本总数为 596；vendored pypdf 的元数据和许可证文件仍在单独的 `vendor` 项中。

下列 21 个包仍缺少包根目录通知。其安装清单都声明了许可证标识，但声明本身不是许可证全文。两个包另含可核实的子目录文件；另外 19 个包在本次递归范围内没有发现许可证/通知文件。

| 包 | 版本 | 清单声明 | 根通知 | 安装树子目录文件 | 补充来源 |
| --- | --- | --- | --- | ---: | --- |
| `@aws-sdk/credential-provider-http` | 3.972.76 | Apache-2.0 | 缺失 | 0 | v3.1150.0 候选 tag；无构建绑定 |
| `@aws-sdk/credential-provider-login` | 3.972.81 | Apache-2.0 | 缺失 | 0 | v3.1150.0 候选 tag；无构建绑定 |
| `@aws-sdk/nested-clients` | 3.997.48 | Apache-2.0 | 缺失 | 0 | v3.1150.0 候选 tag；无构建绑定 |
| `sherpa-onnx-linux-x64` | 1.13.8 | Apache-2.0 | 缺失 | 0 | npm gitHead |
| `sherpa-onnx-node` | 1.13.8 | Apache-2.0 | 缺失 | 0 | npm gitHead |
| `saxes` | 6.0.0 | ISC | 缺失 | 0 | npm gitHead |
| `@img/sharp-libvips-linux-x64` | 1.3.4 | LGPL-3.0-or-later | 缺失 | 0 | SLSA 来源已绑定；许可声明冲突 |
| `@deepseek-ai/dsh-experimental-inspector` | 0.2.1-alpha.4 | MIT | 缺失 | 29 | 同版本固定源码检出 |
| `@earendil-works/pi-ai` | 1.2.0 | MIT | 缺失 | 0 | v1.2.0 标签 |
| `@earendil-works/pi-telemetry` | 1.2.0 | MIT | 缺失 | 0 | v1.2.0 标签 |
| `@esbuild/linux-x64` | 0.28.2 | MIT | 缺失 | 0 | npm gitHead |
| `@koromix/koffi-linux-x64` | 3.1.1 | MIT | 缺失 | 0 | 同版本 Koffi 包 |
| `@xterm/addon-serialize` | 0.14.0 | MIT | 缺失 | 0 | npm gitHead |
| `@xterm/headless` | 6.0.0 | MIT | 缺失 | 0 | npm gitHead |
| `brotli` | 1.3.3 | MIT | 缺失 | 0 | npm gitHead；无正文 |
| `data-uri-to-buffer` | 4.0.1 | MIT | 缺失 | 0 | npm gitHead；无正文 |
| `dfa` | 1.2.0 | MIT | 缺失 | 0 | npm gitHead；无正文 |
| `fontkit` | 2.0.4 | MIT | 缺失 | 0 | npm gitHead；只有字体样例许可 |
| `proxy-agent-negotiate` | 1.1.0 | MIT | 缺失 | 0 | SLSA 来源已绑定；无正文 |
| `standardwebhooks` | 1.1.1 | MIT | 缺失 | 0 | npm gitHead |
| `@deepseek-ai/libreoffice-kit-wasm` | 0.1.5 | MPL-2.0 | 缺失 | 2 | 已有包内 LICENSE/NOTICE |

另外 9 份真实嵌套许可来自已有根通知的包，均已纳入清单：`openai` 3、`protobufjs` 1、`@anthropic-ai/sdk` 1、`koffi` 2、`tree-sitter` 1、`undici` 1。40 份安装树嵌套文件中的其余 31 份来自上表两包。

`@img/sharp-libvips-linux-x64@1.3.4` 的 npm 元数据和 `npm/linux-x64/package.json` 均声明 `LGPL-3.0-or-later`；npm 对应 `gitHead` 的 sharp-libvips 仓库根 `LICENSE` 摘要为 `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1`，开头标为 Apache License 2.0。该根文件不能据此替代包声明的 LGPL 文本，本次没有将它复制为该包的许可证通知；这项来源/声明差异仍需复核。

Inspector 补充文本来自同版本固定源码提交 [`86a402200d95fecef4529d969836f1fe13c6cb0d`](https://github.com/deepseek-ai/deepseek-harness/tree/86a402200d95fecef4529d969836f1fe13c6cb0d)：该提交中的 `packages/experimental/inspector/package.json` 声明包名、版本 `0.2.1-alpha.4` 和 MIT，根 `LICENSE` 为 MIT。该包的已安装副本仍缺根通知，且其 29 份 `lib/devtools` 文件是所含第三方许可，不替代包自身的 MIT 文本。

## 追加来源核查

2026-10-17 追加检查 npm registry 为 `proxy-agent-negotiate@1.1.0` 发布的 SLSA provenance：subject 是该精确包版本，SHA-512 与 npm `dist.integrity` 一致；来源为 `TooTallNate/proxy-agents` 的 `.github/workflows/release.yml`，解析提交为 `b7e5f7ccce1a3ac5b339cc4c587974e8989cbc16`，workflow run 为 `26354995994` attempt 4。固定提交的 `packages/negotiate/package.json` 名称、版本和 MIT 声明吻合，且 `files` 仅列出 `dist`。已查的包目录许可证位置未发现文本，提交根 `LICENSE` 返回 404；GitHub tree API 返回 403，故未声称已枚举仓库所有路径。该 provenance 补强了包到源码的对应关系，但没有提供可归档的许可证全文，因此未新增通知副本。

三个 AWS SDK 包的 npm 元数据没有 `gitHead` 或发布 attestations；针对清单所列包名/版本的 git tag 查询没有返回匹配引用，GitHub 源码树 API 查询受 403 限制。现有证据无法把某个固定源码提交和发布包可靠绑定，也未补入许可证文本。此次追加来源核查没有改变库存数量或缺失数。

后续定向核查见[来源研究记录](dependency-source-research-development-20261017.md)：三个 npm tarball 的 SHA-512 均与 registry SRI 和锁文件一致，可固定确切发布字节；registry 仍没有 `gitHead` 或 provenance attestation。AWS 官方 `v3.1150.0` tag 中两个 credential-provider 包的清单版本匹配，是发布时源码候选，不构成 tarball 到提交的构建绑定；该 tag 不含 `nested-clients` 清单，后续提交中的匹配清单也晚于发布四天。tarball 均声明 Apache-2.0，但没有许可证正文；上游仓库根有 Apache-2.0 全文。上述材料不改变“未可靠绑定来源”或“许可证文本未归档”的库存结论，也不构成法律判断。

对有精确 npm `gitHead` 的源码另检查了固定提交 codeload tarball 的完整目录项，按 `license`、`licence`、`copying`、`notice`、`copyright` 文件名模式筛选：`brotli@1.3.3`（`devongovett/brotli.js@e36051345f6d27a56e5f39ea70d2f789b8574046`）、`data-uri-to-buffer@4.0.1`（`TooTallNate/node-data-uri-to-buffer@85cd8c854aefbf1bb636789d80364cfac8ea1583`）和 `dfa@1.2.0`（`devongovett/dfa@3f5e603e5082caedabefefdf53e8a6ca3111e966`）均无匹配文件。`fontkit@2.0.4`（`foliojs/fontkit@fbf3b9ef21eebd219eb73e666faed573af0fba09`）只有 `test/data/{NotoSans,OpenSans,fonttest}/LICENSE.txt` 三份字体样例许可，不能替代 fontkit 本身许可。

`@img/sharp-libvips-linux-x64@1.3.4` 的固定提交 `lovell/sharp-libvips@ebb95f8add54eee8bed840e3fb587e4cbec857d7` 归档中只有根 `LICENSE`；精确的 `npm/linux-x64/package.json`（SHA-256 `e6edd04552250f392f238af05da633486cbe38976c3022feb6fe651562462311`）声明 `LGPL-3.0-or-later`，而根许可证（SHA-256 `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1`）是 Apache 2.0，不能代替包声明。`proxy-agents@b7e5f7ccce1a3ac5b339cc4c587974e8989cbc16` 的归档没有仓库根许可文件或 `packages/negotiate/LICENSE`；发现的 11 个 `packages/*/LICENSE` 均属于兄弟包，没有从中为 `proxy-agent-negotiate` 补文本。以上固定归档检查未发现可新增的包级许可证正文。

### 2026-10-17 九包发布来源补查

[追加来源报告](dependency-license-source-followup-development-20261017.md)对九个未归档许可证正文的包重新核对 registry 精确版本元数据、tarball、锁文件及上游来源。九个 tarball 的 SHA-512 均与 registry SRI 和锁文件相符，tarball 内均未找到许可证/通知文件。AWS `v3.1150.0` 发布 tag 的 `packages-internal/` 下三份清单都匹配目标包精确版本与 Apache-2.0 声明，但没有证据把该 tag 绑定到发布构建；这更正了前一段把 `nested-clients` 路径写作 `packages/` 后得到的“tag 无清单”结论。sharp-libvips 和 `proxy-agent-negotiate` 的 npm SLSA provenance subject 与实算 tarball 摘要一致并指向固定源码提交；前者仍有 LGPL 包声明与 Apache 根 `LICENSE` 不一致，后者及其固定归档仍没有包级许可正文。其余四个 MIT 包的 npm `gitHead` 关联到精确源码提交，但核查来源仍未提供可归档的包级许可正文。

## 尚未关闭

当前项目的 `package.json` 将项目标记为 private，但没有声明项目许可证；项目目录也没有自有 `LICENSE`/`COPYING`/`NOTICE` 文件。21 个缺根包中，已有 11 个包从精确版本源码或同版本包补充文本，LibreOffice 包在安装树中另含其 LICENSE/NOTICE。剩余 9 个包级许可文本未归档：三个 AWS SDK 包、sharp 声明与仓库 LICENSE 不一致的包、`brotli`、`data-uri-to-buffer`、`dfa`、`fontkit` 和 `proxy-agent-negotiate`。AWS 来源报告现确认 `v3.1150.0` tag 下三份版本匹配清单，但发布构建绑定仍缺；sharp 与 proxy-agent-negotiate 已有匹配 tarball 摘要的 SLSA 来源证据，仍无可归档许可证正文。上述来源改进不改变通知库存。本记录不从 SPDX 标识合成许可证文件，也不作兼容性或法律结论。`legalReviewCompleted` 保持 `false`；完整平台依赖覆盖和项目许可证决定仍未完成。

可用[安装树收集脚本](dependency-inventory-development-20261016-01/collect-nested-notices.mjs)、[gitHead 收集脚本](dependency-inventory-development-20261016-01/collect-githead-notices.mjs)和[固定标签/同版本来源收集脚本](dependency-inventory-development-20261016-01/collect-release-notices.mjs)重复复制并校验通知。来源摘要或已复制内容变化时会失败。

### 2026-10-17 lockfile-only tarball 核查

[追加核查报告](lockfile-license-artifacts-development-20261017.md)覆盖锁文件中未出现在已安装清单的 96 个包版本。逐个核对 registry 元数据、lockfile/registry SRI，并对下载的精确 tarball 实算 SHA-512，96/96 均匹配。tarball 内实际找到 47 份许可/NOTICE 文件，分布在 43 个包，其中 39 个有包根通知、4 个只有嵌套通知；另 53 个包未发现匹配文件。文件逐字节收录，哈希与来源列在[结构化结果](lockfile-license-artifacts-development-20261017/results.json)，可由[收集脚本](lockfile-license-artifacts-development-20261017/collect-lockfile-only-notices.mjs)复跑。

该结果独立于原 596 份已安装依赖通知副本库存，没有合并或重写原清单。后续[同源补充报告](lockfile-license-supplemental-sources-development-20261017.md)从固定版本来源为 44 个 lockfile-only 包增加 44 份逐包副本；加上 47 份 tarball 内文件，96 个锁文件包版本中 87 个有 tarball 通知文件或已核验同源文本，另 9 个仍未覆盖。按归档副本合计为 687 份（596 + 47 + 44），已安装依赖原计数仍是 596；原 9 个包级全文缺口、项目许可证决定和法律复核仍未完成。此处只记录 artifact 内容与摘要，不作许可适用或合规判断。
