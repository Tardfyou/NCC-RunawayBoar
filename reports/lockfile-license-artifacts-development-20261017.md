# Lockfile-Only 许可证文件核查

记录日期：2026-10-17。范围为项目 `pnpm-lock.yaml` 第二份 YAML 文档中的 96 个包版本键；pnpm executable 自身的第一份文档不在范围内。锁文件 SHA-256 为 `b02b533b2e15e77381323354764d9478ff551ae56030920d6f4a39d084659626`。

## 方法与结果

使用 YAML 解析器从第二份文档计算与已安装 artifact 清单的差集。逐个读取 npm registry 精确版本元数据，核对 lockfile `resolution.integrity` 与 registry `dist.integrity`；随后下载对应 tarball，在内存中实算 SHA-512 并与两处 SRI 比对。96 个版本的 registry 身份、lockfile/registry SRI 和实际 tarball SHA-512 均匹配。

使用 Python 标准库 `tarfile` 在内存中枚举归档成员，只复制包内普通文件名匹配 `license`、`licence`、`copying`、`notice` 或 `copyright` 的文件，并排除代码与元数据扩展名。没有安装包，没有把 tarball 解压到文件系统。本节只记录 tarball 自身携带的文件；随后对其中 44 个缺文件包作了独立的同版本来源补充，见[补充报告](lockfile-license-supplemental-sources-development-20261017.md)。逐包来源、声明字段、平台条件、tarball URL、SHA-256/SRI 及每份文件的 SHA-256/字节数见[结构化结果](lockfile-license-artifacts-development-20261017/results.json)；[收集脚本](lockfile-license-artifacts-development-20261017/collect-lockfile-only-notices.mjs)可复跑。

96 个包中，43 个 tarball 含有匹配文件，共收录 47 份逐字节副本；39 个包含包根通知，另外 4 个只有嵌套通知；53 个 tarball 未发现匹配文件。该追加目录独立于[已安装依赖库存](dependency-inventory-development-20261016-01/inventory.json)：原 596 份副本计数不变。后续另从同仓库固定来源为 44 个目标包补入 44 份来源副本；目前 87/96 个 lockfile-only 包版本有 tarball 通知文件或已核验同源文本，另 9 个仍未覆盖。若仅按归档副本计数，两个范围及补充来源合计 687 份；原库存所列 9 个已安装包级文本缺口仍未关闭。

## 已收录文件

下列链接指向从精确 npm tarball 字节复制的文件。4 个只有嵌套文件的包保留原归档路径；它们不因此获得包根通知。

| 包版本 | Tarball 内文件 |
| --- | --- |
| `@deepseek-ai/libreoffice-kit-darwin-arm64@0.1.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-darwin-arm64/0.1.5/program/LibreOfficeDev.app/Contents/Resources/LICENSE), [NOTICE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-darwin-arm64/0.1.5/program/LibreOfficeDev.app/Contents/Resources/NOTICE) |
| `@deepseek-ai/libreoffice-kit-darwin-x64@0.1.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-darwin-x64/0.1.5/program/LibreOfficeDev.app/Contents/Resources/LICENSE), [NOTICE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-darwin-x64/0.1.5/program/LibreOfficeDev.app/Contents/Resources/NOTICE) |
| `@deepseek-ai/libreoffice-kit-win32-arm64@0.1.5` | [NOTICE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-win32-arm64/0.1.5/program/NOTICE), [license.txt](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-win32-arm64/0.1.5/program/license.txt) |
| `@deepseek-ai/libreoffice-kit-win32-x64@0.1.5` | [NOTICE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-win32-x64/0.1.5/program/NOTICE), [license.txt](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__libreoffice-kit-win32-x64/0.1.5/program/license.txt) |
| `@deepseek-ai/node-addon-system-darwin-arm64@0.1.2` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__node-addon-system-darwin-arm64/0.1.2/LICENSE) |
| `@deepseek-ai/node-addon-system-darwin-x64@0.1.2` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__node-addon-system-darwin-x64/0.1.2/LICENSE) |
| `@deepseek-ai/node-addon-system-linux-arm64@0.1.2` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@deepseek-ai__node-addon-system-linux-arm64/0.1.2/LICENSE) |
| `@emnapi/runtime@1.11.3` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@emnapi__runtime/1.11.3/LICENSE) |
| `@img/sharp-darwin-arm64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-darwin-arm64/0.35.5/LICENSE) |
| `@img/sharp-darwin-x64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-darwin-x64/0.35.5/LICENSE) |
| `@img/sharp-freebsd-wasm32@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-freebsd-wasm32/0.35.5/LICENSE) |
| `@img/sharp-linux-arm64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linux-arm64/0.35.5/LICENSE) |
| `@img/sharp-linux-arm@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linux-arm/0.35.5/LICENSE) |
| `@img/sharp-linux-ppc64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linux-ppc64/0.35.5/LICENSE) |
| `@img/sharp-linux-riscv64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linux-riscv64/0.35.5/LICENSE) |
| `@img/sharp-linux-s390x@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linux-s390x/0.35.5/LICENSE) |
| `@img/sharp-linuxmusl-arm64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linuxmusl-arm64/0.35.5/LICENSE) |
| `@img/sharp-linuxmusl-x64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-linuxmusl-x64/0.35.5/LICENSE) |
| `@img/sharp-wasm32@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-wasm32/0.35.5/LICENSE) |
| `@img/sharp-webcontainers-wasm32@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-webcontainers-wasm32/0.35.5/LICENSE) |
| `@img/sharp-win32-arm64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-win32-arm64/0.35.5/LICENSE) |
| `@img/sharp-win32-ia32@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-win32-ia32/0.35.5/LICENSE) |
| `@img/sharp-win32-x64@0.35.5` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@img__sharp-win32-x64/0.35.5/LICENSE) |
| `@vscode/ripgrep-darwin-arm64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-darwin-arm64/1.18.0/LICENSE) |
| `@vscode/ripgrep-darwin-x64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-darwin-x64/1.18.0/LICENSE) |
| `@vscode/ripgrep-linux-arm64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-linux-arm64/1.18.0/LICENSE) |
| `@vscode/ripgrep-linux-arm@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-linux-arm/1.18.0/LICENSE) |
| `@vscode/ripgrep-linux-ia32@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-linux-ia32/1.18.0/LICENSE) |
| `@vscode/ripgrep-linux-ppc64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-linux-ppc64/1.18.0/LICENSE) |
| `@vscode/ripgrep-linux-riscv64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-linux-riscv64/1.18.0/LICENSE) |
| `@vscode/ripgrep-linux-s390x@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-linux-s390x/1.18.0/LICENSE) |
| `@vscode/ripgrep-win32-arm64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-win32-arm64/1.18.0/LICENSE) |
| `@vscode/ripgrep-win32-ia32@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-win32-ia32/1.18.0/LICENSE) |
| `@vscode/ripgrep-win32-x64@1.18.0` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/@vscode__ripgrep-win32-x64/1.18.0/LICENSE) |
| `fsevents@2.3.3` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/fsevents/2.3.3/LICENSE) |
| `node-addon-require-builtin-darwin-arm64@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-darwin-arm64/0.1.9/LICENSE) |
| `node-addon-require-builtin-darwin-x64@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-darwin-x64/0.1.9/LICENSE) |
| `node-addon-require-builtin-linux-arm64-gnu@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-linux-arm64-gnu/0.1.9/LICENSE) |
| `node-addon-require-builtin-linux-arm64-musl@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-linux-arm64-musl/0.1.9/LICENSE) |
| `node-addon-require-builtin-linux-x64-musl@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-linux-x64-musl/0.1.9/LICENSE) |
| `node-addon-require-builtin-win32-arm64-msvc@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-win32-arm64-msvc/0.1.9/LICENSE) |
| `node-addon-require-builtin-win32-ia32-msvc@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-win32-ia32-msvc/0.1.9/LICENSE) |
| `node-addon-require-builtin-win32-x64-msvc@0.1.9` | [LICENSE](lockfile-license-artifacts-development-20261017/notices/node-addon-require-builtin-win32-x64-msvc/0.1.9/LICENSE) |

## 边界

47 份文件只证明相应 tarball 实际携带这些字节，不证明清单声明的 SPDX 表达式正确、文件覆盖全部依赖义务或项目满足任何法律要求。53 个缺文件的 tarball 中，44 个另有明确标注的同源副本；剩余 9 个 `@img/sharp-libvips-*` 目标包因 LGPL 声明与 Apache 根许可证冲突而未补文本。原有 9 个已安装包级文本缺口、项目许可证决定和法律复核仍未关闭。vendored pypdf 单独登记，未混入以上 npm 计数。
