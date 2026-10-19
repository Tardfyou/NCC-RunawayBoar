# 九个 sharp-libvips 条目的 LGPL 标准文本补充

日期：2026-10-19。此前的一手来源核查确认，九个 lockfile-only `@img/sharp-libvips-*` 1.3.4 条目都声明 `LGPL-3.0-or-later`，精确 tarball 均未附包级许可证正文。核查同时确认官方 release workspace 的同版本清单和仓库根 Apache 文本，但未解决包级 LGPL 声明与仓库根文本的范围关系。详见[一手来源核查](lockfile-lgpl-canonical-text-development-20261019.md)及[tarball 增量复核](dependency-license-primary-incremental-development-20261018.md)。

本补充将 GNU/FSF 官方页面的 LGPL v3（2007-06-29）正文逐字收录为一个独立的通用参考文件：[LGPL-3.0-or-later.txt](lockfile-license-artifacts-development-20261017/supplemental-texts/LGPL-3.0-or-later.txt)。正文共 7,652 字节，SHA-256 为 `e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118`，与[一手来源报告](lockfile-lgpl-canonical-text-development-20261019.md)记录的 GNU/FSF 文本摘要一致。SPDX 固定版本文本亦由同一报告独立核验；该文件采用 GNU/FSF 页面版本。

[结构化映射](lockfile-license-artifacts-development-20261017/lgpl-canonical-text-supplement-20261019.json)把这份共享文本关联到九个精确包名、版本和 lockfile SRI；[验证脚本](lockfile-license-artifacts-development-20261017/verify-lgpl-canonical-supplement.mjs)会重新核对锁文件摘要、九个包身份及正文摘要。映射不把共用文本复制成九份，也不把它标作任何 npm tarball 中的文件。

这次补充只提高了可取得的标准许可证参考文本覆盖：先前 47 份 tarball 内文本和 44 份同版本来源补充仍是 87/96 个 lockfile-only 包版本；其余九项现在另有通用 LGPL 标准正文可供参考。九个精确 tarball 的“未包含许可证正文”审计结论不变。标准文本不证明 LGPL 对特定包组件的适用范围，不解决 Apache 根文本与 LGPL 清单声明的关系，不代替项目许可证决定或法律复核；G4 继续开放。
