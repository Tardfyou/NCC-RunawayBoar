# Lockfile-Only 同源许可证文本补充

记录日期：2026-10-17。上游 npm tarball 中没有匹配许可文件的 53 个 lockfile-only 包，经同版本来源核对后，有 44 个可以从已核验的同仓库来源补入相同许可文本。以下补充不表示 tarball 自身包含该文件，也不表示逐包发布构建已与源码绑定。

## 方法与结果

- 25 个 @esbuild/*@0.28.2 包：registry 仓库、MIT 声明与精确 gitHead 均匹配固定来源提交 609683d892977362a0f99026cb74b96263d728a9；固定源许可重新下载并核验 SHA-256。
- 14 个 @koromix/koffi-* 3.1.1 包：registry 仓库与 MIT 声明匹配已安装的 koffi@3.1.1 兄弟包；其 package manifest 摘要和已核验根许可证为同版本。registry 没有提供这些平台包的 gitHead，因此按同版本兄弟来源记录。
- 5 个 sherpa-onnx-* 1.13.8 包：registry 仓库、版本和 Apache-2.0 声明匹配固定来源；4 个平台包的 gitHead 与提交 11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf 一致，第 5 个无 gitHead，单独标注为同版本兄弟来源。固定源 LICENSE 已重新下载并核验 SHA-256。

共复制 44 份文件，来自 3 份唯一源文本。逐包 metadata、tarball SRI、来源类型、提交和文本摘要见[结构化结果](lockfile-license-artifacts-development-20261017/supplemental-source-results.json)；[收集脚本](lockfile-license-artifacts-development-20261017/collect-supplemental-notices.mjs)会重新验证全部身份和摘要。

| Package version | Source relation | Included text |
| --- | --- | --- |
| @esbuild/aix-ppc64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__aix-ppc64/0.28.2/LICENSE.md) |
| @esbuild/android-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__android-arm64/0.28.2/LICENSE.md) |
| @esbuild/android-arm@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__android-arm/0.28.2/LICENSE.md) |
| @esbuild/android-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__android-x64/0.28.2/LICENSE.md) |
| @esbuild/darwin-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__darwin-arm64/0.28.2/LICENSE.md) |
| @esbuild/darwin-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__darwin-x64/0.28.2/LICENSE.md) |
| @esbuild/freebsd-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__freebsd-arm64/0.28.2/LICENSE.md) |
| @esbuild/freebsd-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__freebsd-x64/0.28.2/LICENSE.md) |
| @esbuild/linux-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-arm64/0.28.2/LICENSE.md) |
| @esbuild/linux-arm@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-arm/0.28.2/LICENSE.md) |
| @esbuild/linux-ia32@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-ia32/0.28.2/LICENSE.md) |
| @esbuild/linux-loong64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-loong64/0.28.2/LICENSE.md) |
| @esbuild/linux-mips64el@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-mips64el/0.28.2/LICENSE.md) |
| @esbuild/linux-ppc64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-ppc64/0.28.2/LICENSE.md) |
| @esbuild/linux-riscv64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-riscv64/0.28.2/LICENSE.md) |
| @esbuild/linux-s390x@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__linux-s390x/0.28.2/LICENSE.md) |
| @esbuild/netbsd-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__netbsd-arm64/0.28.2/LICENSE.md) |
| @esbuild/netbsd-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__netbsd-x64/0.28.2/LICENSE.md) |
| @esbuild/openbsd-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__openbsd-arm64/0.28.2/LICENSE.md) |
| @esbuild/openbsd-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__openbsd-x64/0.28.2/LICENSE.md) |
| @esbuild/openharmony-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__openharmony-arm64/0.28.2/LICENSE.md) |
| @esbuild/sunos-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__sunos-x64/0.28.2/LICENSE.md) |
| @esbuild/win32-arm64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__win32-arm64/0.28.2/LICENSE.md) |
| @esbuild/win32-ia32@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__win32-ia32/0.28.2/LICENSE.md) |
| @esbuild/win32-x64@0.28.2 | npm gitHead 609683d892977362a0f99026cb74b96263d728a9 | [LICENSE.md](lockfile-license-artifacts-development-20261017/source-notices/@esbuild__win32-x64/0.28.2/LICENSE.md) |
| @koromix/koffi-darwin-arm64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-darwin-arm64/3.1.1/LICENSE.txt) |
| @koromix/koffi-darwin-x64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-darwin-x64/3.1.1/LICENSE.txt) |
| @koromix/koffi-freebsd-arm64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-freebsd-arm64/3.1.1/LICENSE.txt) |
| @koromix/koffi-freebsd-ia32@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-freebsd-ia32/3.1.1/LICENSE.txt) |
| @koromix/koffi-freebsd-x64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-freebsd-x64/3.1.1/LICENSE.txt) |
| @koromix/koffi-linux-arm64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-linux-arm64/3.1.1/LICENSE.txt) |
| @koromix/koffi-linux-ia32@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-linux-ia32/3.1.1/LICENSE.txt) |
| @koromix/koffi-linux-loong64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-linux-loong64/3.1.1/LICENSE.txt) |
| @koromix/koffi-linux-riscv64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-linux-riscv64/3.1.1/LICENSE.txt) |
| @koromix/koffi-openbsd-ia32@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-openbsd-ia32/3.1.1/LICENSE.txt) |
| @koromix/koffi-openbsd-x64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-openbsd-x64/3.1.1/LICENSE.txt) |
| @koromix/koffi-win32-arm64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-win32-arm64/3.1.1/LICENSE.txt) |
| @koromix/koffi-win32-ia32@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-win32-ia32/3.1.1/LICENSE.txt) |
| @koromix/koffi-win32-x64@3.1.1 | same-version sibling package | [LICENSE.txt](lockfile-license-artifacts-development-20261017/source-notices/@koromix__koffi-win32-x64/3.1.1/LICENSE.txt) |
| sherpa-onnx-darwin-arm64@1.13.8 | npm gitHead 11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf | [LICENSE](lockfile-license-artifacts-development-20261017/source-notices/sherpa-onnx-darwin-arm64/1.13.8/LICENSE) |
| sherpa-onnx-darwin-x64@1.13.8 | npm gitHead 11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf | [LICENSE](lockfile-license-artifacts-development-20261017/source-notices/sherpa-onnx-darwin-x64/1.13.8/LICENSE) |
| sherpa-onnx-linux-arm64@1.13.8 | npm gitHead 11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf | [LICENSE](lockfile-license-artifacts-development-20261017/source-notices/sherpa-onnx-linux-arm64/1.13.8/LICENSE) |
| sherpa-onnx-win-ia32@1.13.8 | same-version sibling source; target has no gitHead | [LICENSE](lockfile-license-artifacts-development-20261017/source-notices/sherpa-onnx-win-ia32/1.13.8/LICENSE) |
| sherpa-onnx-win-x64@1.13.8 | npm gitHead 11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf | [LICENSE](lockfile-license-artifacts-development-20261017/source-notices/sherpa-onnx-win-x64/1.13.8/LICENSE) |

## 未关闭项

另 9 个 lockfile-only @img/sharp-libvips-* 1.3.4 包仍未补文本：包声明为 LGPL-3.0-or-later，而已定位的同仓库根 LICENSE 为 Apache-2.0，不能用冲突文本替代。96 个锁文件包版本中有 87 个含 tarball 通知或已核验同源文本，另 9 个未覆盖；原 tarball 内容审计仍如实记录 53 个 tarball 自身没有匹配文件。原已安装依赖 596 份库存未改，本轮另增加 44 份来源补充副本；项目许可证和法律复核仍未完成。
