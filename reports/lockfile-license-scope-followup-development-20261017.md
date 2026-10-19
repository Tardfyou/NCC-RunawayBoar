# Lockfile-Only Platform Package Registry Follow-up

Recorded: 2026-10-17

## Scope and method

This follow-up covers the 96 package/version artifacts present in the second YAML document of the project `pnpm-lock.yaml`, but absent from the installed-artifact set in [`dependency-inventory-development-20261016-01/inventory.json`](dependency-inventory-development-20261016-01/inventory.json). The project document has 660 unique package keys; the inventory contains 564 unique package/version IDs, all of which match the project document, leaving 96 lock-only IDs. The first lockfile document is the pnpm executable's platform package set, not the project package document, and was not included in this comparison.

The lockfile SHA-256 is `b02b533b2e15e77381323354764d9478ff551ae56030920d6f4a39d084659626`, matching the hash recorded by the inventory. Package IDs were parsed from lockfile keys as exact `name@version` values, with peer-context suffixes ignored where present. Each lock-only ID was queried at its exact package/version endpoint on the primary npm registry (`https://registry.npmjs.org/`). The table records the registry version metadata's `license` field verbatim, including compound expressions, and compares the lockfile `resolution.integrity` with registry `dist.integrity` after splitting on whitespace and sorting SRI tokens.

All 96 exact-version registry records were returned successfully. The license field was present in 96/96 records. The lockfile and registry SRI values matched in 96/96 records; there were no mismatches or unresolved records. The lockfile declares platform constraints (`os`, `cpu`, or `libc`) for 94 records; 2 have none. Constraints shown below are copied from the project lockfile. Registry metadata is descriptive package metadata only: this report does not interpret licensing terms, assess distribution obligations, or make a legal conclusion. It does not inspect or download package tarballs.

## Exact package records

| Package and version | npm registry `license` field | Lock SRI vs registry `dist.integrity` | Lockfile platform constraints | Primary registry record |
| --- | --- | --- | --- | --- |
| `@deepseek-ai/libreoffice-kit-darwin-arm64@0.1.5` | `MPL-2.0` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Flibreoffice-kit-darwin-arm64/0.1.5) |
| `@deepseek-ai/libreoffice-kit-darwin-x64@0.1.5` | `MPL-2.0` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Flibreoffice-kit-darwin-x64/0.1.5) |
| `@deepseek-ai/libreoffice-kit-win32-arm64@0.1.5` | `MPL-2.0` | Match | `os=win32`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Flibreoffice-kit-win32-arm64/0.1.5) |
| `@deepseek-ai/libreoffice-kit-win32-x64@0.1.5` | `MPL-2.0` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Flibreoffice-kit-win32-x64/0.1.5) |
| `@deepseek-ai/node-addon-system-darwin-arm64@0.1.2` | `BSD-3-Clause` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Fnode-addon-system-darwin-arm64/0.1.2) |
| `@deepseek-ai/node-addon-system-darwin-x64@0.1.2` | `BSD-3-Clause` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Fnode-addon-system-darwin-x64/0.1.2) |
| `@deepseek-ai/node-addon-system-linux-arm64@0.1.2` | `BSD-3-Clause` | Match | `os=linux`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40deepseek-ai%2Fnode-addon-system-linux-arm64/0.1.2) |
| `@emnapi/runtime@1.11.3` | `MIT` | Match | None | [metadata](https://registry.npmjs.org/%40emnapi%2Fruntime/1.11.3) |
| `@esbuild/aix-ppc64@0.28.2` | `MIT` | Match | `os=aix`; `cpu=ppc64` | [metadata](https://registry.npmjs.org/%40esbuild%2Faix-ppc64/0.28.2) |
| `@esbuild/android-arm@0.28.2` | `MIT` | Match | `os=android`; `cpu=arm` | [metadata](https://registry.npmjs.org/%40esbuild%2Fandroid-arm/0.28.2) |
| `@esbuild/android-arm64@0.28.2` | `MIT` | Match | `os=android`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fandroid-arm64/0.28.2) |
| `@esbuild/android-x64@0.28.2` | `MIT` | Match | `os=android`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fandroid-x64/0.28.2) |
| `@esbuild/darwin-arm64@0.28.2` | `MIT` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fdarwin-arm64/0.28.2) |
| `@esbuild/darwin-x64@0.28.2` | `MIT` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fdarwin-x64/0.28.2) |
| `@esbuild/freebsd-arm64@0.28.2` | `MIT` | Match | `os=freebsd`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Ffreebsd-arm64/0.28.2) |
| `@esbuild/freebsd-x64@0.28.2` | `MIT` | Match | `os=freebsd`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Ffreebsd-x64/0.28.2) |
| `@esbuild/linux-arm@0.28.2` | `MIT` | Match | `os=linux`; `cpu=arm` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-arm/0.28.2) |
| `@esbuild/linux-arm64@0.28.2` | `MIT` | Match | `os=linux`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-arm64/0.28.2) |
| `@esbuild/linux-ia32@0.28.2` | `MIT` | Match | `os=linux`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-ia32/0.28.2) |
| `@esbuild/linux-loong64@0.28.2` | `MIT` | Match | `os=linux`; `cpu=loong64` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-loong64/0.28.2) |
| `@esbuild/linux-mips64el@0.28.2` | `MIT` | Match | `os=linux`; `cpu=mips64el` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-mips64el/0.28.2) |
| `@esbuild/linux-ppc64@0.28.2` | `MIT` | Match | `os=linux`; `cpu=ppc64` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-ppc64/0.28.2) |
| `@esbuild/linux-riscv64@0.28.2` | `MIT` | Match | `os=linux`; `cpu=riscv64` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-riscv64/0.28.2) |
| `@esbuild/linux-s390x@0.28.2` | `MIT` | Match | `os=linux`; `cpu=s390x` | [metadata](https://registry.npmjs.org/%40esbuild%2Flinux-s390x/0.28.2) |
| `@esbuild/netbsd-arm64@0.28.2` | `MIT` | Match | `os=netbsd`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fnetbsd-arm64/0.28.2) |
| `@esbuild/netbsd-x64@0.28.2` | `MIT` | Match | `os=netbsd`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fnetbsd-x64/0.28.2) |
| `@esbuild/openbsd-arm64@0.28.2` | `MIT` | Match | `os=openbsd`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fopenbsd-arm64/0.28.2) |
| `@esbuild/openbsd-x64@0.28.2` | `MIT` | Match | `os=openbsd`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fopenbsd-x64/0.28.2) |
| `@esbuild/openharmony-arm64@0.28.2` | `MIT` | Match | `os=openharmony`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fopenharmony-arm64/0.28.2) |
| `@esbuild/sunos-x64@0.28.2` | `MIT` | Match | `os=sunos`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fsunos-x64/0.28.2) |
| `@esbuild/win32-arm64@0.28.2` | `MIT` | Match | `os=win32`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fwin32-arm64/0.28.2) |
| `@esbuild/win32-ia32@0.28.2` | `MIT` | Match | `os=win32`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40esbuild%2Fwin32-ia32/0.28.2) |
| `@esbuild/win32-x64@0.28.2` | `MIT` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40esbuild%2Fwin32-x64/0.28.2) |
| `@img/sharp-darwin-arm64@0.35.5` | `Apache-2.0` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-darwin-arm64/0.35.5) |
| `@img/sharp-darwin-x64@0.35.5` | `Apache-2.0` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-darwin-x64/0.35.5) |
| `@img/sharp-freebsd-wasm32@0.35.5` | `Apache-2.0` | Match | `os=freebsd` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-freebsd-wasm32/0.35.5) |
| `@img/sharp-libvips-darwin-arm64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-darwin-arm64/1.3.4) |
| `@img/sharp-libvips-darwin-x64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-darwin-x64/1.3.4) |
| `@img/sharp-libvips-linux-arm@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=arm`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linux-arm/1.3.4) |
| `@img/sharp-libvips-linux-arm64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=arm64`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linux-arm64/1.3.4) |
| `@img/sharp-libvips-linux-ppc64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=ppc64`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linux-ppc64/1.3.4) |
| `@img/sharp-libvips-linux-riscv64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=riscv64`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linux-riscv64/1.3.4) |
| `@img/sharp-libvips-linux-s390x@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=s390x`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linux-s390x/1.3.4) |
| `@img/sharp-libvips-linuxmusl-arm64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=arm64`; `libc=musl` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linuxmusl-arm64/1.3.4) |
| `@img/sharp-libvips-linuxmusl-x64@1.3.4` | `LGPL-3.0-or-later` | Match | `os=linux`; `cpu=x64`; `libc=musl` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-libvips-linuxmusl-x64/1.3.4) |
| `@img/sharp-linux-arm@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=arm`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linux-arm/0.35.5) |
| `@img/sharp-linux-arm64@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=arm64`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linux-arm64/0.35.5) |
| `@img/sharp-linux-ppc64@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=ppc64`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linux-ppc64/0.35.5) |
| `@img/sharp-linux-riscv64@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=riscv64`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linux-riscv64/0.35.5) |
| `@img/sharp-linux-s390x@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=s390x`; `libc=glibc` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linux-s390x/0.35.5) |
| `@img/sharp-linuxmusl-arm64@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=arm64`; `libc=musl` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linuxmusl-arm64/0.35.5) |
| `@img/sharp-linuxmusl-x64@0.35.5` | `Apache-2.0` | Match | `os=linux`; `cpu=x64`; `libc=musl` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-linuxmusl-x64/0.35.5) |
| `@img/sharp-wasm32@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later AND MIT` | Match | None | [metadata](https://registry.npmjs.org/%40img%2Fsharp-wasm32/0.35.5) |
| `@img/sharp-webcontainers-wasm32@0.35.5` | `Apache-2.0` | Match | `cpu=wasm32` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-webcontainers-wasm32/0.35.5) |
| `@img/sharp-win32-arm64@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | Match | `os=win32`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-win32-arm64/0.35.5) |
| `@img/sharp-win32-ia32@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | Match | `os=win32`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-win32-ia32/0.35.5) |
| `@img/sharp-win32-x64@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40img%2Fsharp-win32-x64/0.35.5) |
| `@koromix/koffi-darwin-arm64@3.1.1` | `MIT` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-darwin-arm64/3.1.1) |
| `@koromix/koffi-darwin-x64@3.1.1` | `MIT` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-darwin-x64/3.1.1) |
| `@koromix/koffi-freebsd-arm64@3.1.1` | `MIT` | Match | `os=freebsd`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-freebsd-arm64/3.1.1) |
| `@koromix/koffi-freebsd-ia32@3.1.1` | `MIT` | Match | `os=freebsd`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-freebsd-ia32/3.1.1) |
| `@koromix/koffi-freebsd-x64@3.1.1` | `MIT` | Match | `os=freebsd`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-freebsd-x64/3.1.1) |
| `@koromix/koffi-linux-arm64@3.1.1` | `MIT` | Match | `os=linux`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-linux-arm64/3.1.1) |
| `@koromix/koffi-linux-ia32@3.1.1` | `MIT` | Match | `os=linux`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-linux-ia32/3.1.1) |
| `@koromix/koffi-linux-loong64@3.1.1` | `MIT` | Match | `os=linux`; `cpu=loong64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-linux-loong64/3.1.1) |
| `@koromix/koffi-linux-riscv64@3.1.1` | `MIT` | Match | `os=linux`; `cpu=riscv64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-linux-riscv64/3.1.1) |
| `@koromix/koffi-openbsd-ia32@3.1.1` | `MIT` | Match | `os=openbsd`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-openbsd-ia32/3.1.1) |
| `@koromix/koffi-openbsd-x64@3.1.1` | `MIT` | Match | `os=openbsd`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-openbsd-x64/3.1.1) |
| `@koromix/koffi-win32-arm64@3.1.1` | `MIT` | Match | `os=win32`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-win32-arm64/3.1.1) |
| `@koromix/koffi-win32-ia32@3.1.1` | `MIT` | Match | `os=win32`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-win32-ia32/3.1.1) |
| `@koromix/koffi-win32-x64@3.1.1` | `MIT` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40koromix%2Fkoffi-win32-x64/3.1.1) |
| `@vscode/ripgrep-darwin-arm64@1.18.0` | `MIT` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-darwin-arm64/1.18.0) |
| `@vscode/ripgrep-darwin-x64@1.18.0` | `MIT` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-darwin-x64/1.18.0) |
| `@vscode/ripgrep-linux-arm@1.18.0` | `MIT` | Match | `os=linux`; `cpu=arm` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-linux-arm/1.18.0) |
| `@vscode/ripgrep-linux-arm64@1.18.0` | `MIT` | Match | `os=linux`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-linux-arm64/1.18.0) |
| `@vscode/ripgrep-linux-ia32@1.18.0` | `MIT` | Match | `os=linux`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-linux-ia32/1.18.0) |
| `@vscode/ripgrep-linux-ppc64@1.18.0` | `MIT` | Match | `os=linux`; `cpu=ppc64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-linux-ppc64/1.18.0) |
| `@vscode/ripgrep-linux-riscv64@1.18.0` | `MIT` | Match | `os=linux`; `cpu=riscv64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-linux-riscv64/1.18.0) |
| `@vscode/ripgrep-linux-s390x@1.18.0` | `MIT` | Match | `os=linux`; `cpu=s390x` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-linux-s390x/1.18.0) |
| `@vscode/ripgrep-win32-arm64@1.18.0` | `MIT` | Match | `os=win32`; `cpu=arm64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-win32-arm64/1.18.0) |
| `@vscode/ripgrep-win32-ia32@1.18.0` | `MIT` | Match | `os=win32`; `cpu=ia32` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-win32-ia32/1.18.0) |
| `@vscode/ripgrep-win32-x64@1.18.0` | `MIT` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/%40vscode%2Fripgrep-win32-x64/1.18.0) |
| `fsevents@2.3.3` | `MIT` | Match | `os=darwin` | [metadata](https://registry.npmjs.org/fsevents/2.3.3) |
| `node-addon-require-builtin-darwin-arm64@0.1.9` | `MIT` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-darwin-arm64/0.1.9) |
| `node-addon-require-builtin-darwin-x64@0.1.9` | `MIT` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-darwin-x64/0.1.9) |
| `node-addon-require-builtin-linux-arm64-gnu@0.1.9` | `MIT` | Match | `os=linux`; `cpu=arm64`; `libc=glibc` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-linux-arm64-gnu/0.1.9) |
| `node-addon-require-builtin-linux-arm64-musl@0.1.9` | `MIT` | Match | `os=linux`; `cpu=arm64`; `libc=musl` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-linux-arm64-musl/0.1.9) |
| `node-addon-require-builtin-linux-x64-musl@0.1.9` | `MIT` | Match | `os=linux`; `cpu=x64`; `libc=musl` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-linux-x64-musl/0.1.9) |
| `node-addon-require-builtin-win32-arm64-msvc@0.1.9` | `MIT` | Match | `os=win32`; `cpu=arm64` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-win32-arm64-msvc/0.1.9) |
| `node-addon-require-builtin-win32-ia32-msvc@0.1.9` | `MIT` | Match | `os=win32`; `cpu=ia32` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-win32-ia32-msvc/0.1.9) |
| `node-addon-require-builtin-win32-x64-msvc@0.1.9` | `MIT` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/node-addon-require-builtin-win32-x64-msvc/0.1.9) |
| `sherpa-onnx-darwin-arm64@1.13.8` | `Apache-2.0` | Match | `os=darwin`; `cpu=arm64` | [metadata](https://registry.npmjs.org/sherpa-onnx-darwin-arm64/1.13.8) |
| `sherpa-onnx-darwin-x64@1.13.8` | `Apache-2.0` | Match | `os=darwin`; `cpu=x64` | [metadata](https://registry.npmjs.org/sherpa-onnx-darwin-x64/1.13.8) |
| `sherpa-onnx-linux-arm64@1.13.8` | `Apache-2.0` | Match | `os=linux`; `cpu=arm64` | [metadata](https://registry.npmjs.org/sherpa-onnx-linux-arm64/1.13.8) |
| `sherpa-onnx-win-ia32@1.13.8` | `Apache-2.0` | Match | `os=win32`; `cpu=ia32` | [metadata](https://registry.npmjs.org/sherpa-onnx-win-ia32/1.13.8) |
| `sherpa-onnx-win-x64@1.13.8` | `Apache-2.0` | Match | `os=win32`; `cpu=x64` | [metadata](https://registry.npmjs.org/sherpa-onnx-win-x64/1.13.8) |
