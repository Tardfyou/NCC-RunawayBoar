#!/usr/bin/env bash
# Optional Linux cross-build adapter. Expose only the generated release directory to Wine.
set -euo pipefail
NCC_BUILDER_SCRIPT="$(readlink -f -- "$0")"
NCC_BUILDER_REPO="$(CDPATH= cd -- "$(dirname -- "$NCC_BUILDER_SCRIPT")/.." && pwd)"
NCC_BUILDER_OUTPUT="$NCC_BUILDER_REPO/.runtime/desktop-release"
NCC_BUILDER_PREFIX="$NCC_BUILDER_REPO/.runtime/desktop-wine-prefix"
mkdir -p "$NCC_BUILDER_PREFIX"
exec docker run --rm --network none \
  --user "$(id -u):$(id -g)" \
  --label org.ncc.purpose=desktop-build --label org.ncc.owner="$(id -u)" \
  -e WINEDEBUG=-all -e WINEPREFIX=/wine-prefix \
  -v "$NCC_BUILDER_OUTPUT:$NCC_BUILDER_OUTPUT" \
  -v "$NCC_BUILDER_PREFIX:/wine-prefix" \
  -w "$NCC_BUILDER_OUTPUT" --entrypoint /usr/bin/wine \
  electronuserland/builder@sha256:41ae540902461b6cbc988987db79547fcc10cda04d2a6c6367504f59d4b37c64 "$@"
