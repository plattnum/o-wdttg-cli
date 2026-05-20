#!/usr/bin/env sh
# owdttg installer — generated for tag __TAG__
# Source: https://github.com/plattnum/o-wdttg-cli
#
# Usage:
#   curl --proto '=https' --tlsv1.2 -LsSf \
#     https://github.com/plattnum/o-wdttg-cli/releases/latest/download/owdttg-installer.sh | sh
#
# Env overrides:
#   OWDTTG_INSTALL_DIR  install destination (default: $HOME/.local/bin)

set -eu

REPO="plattnum/o-wdttg-cli"
TAG="__TAG__"
BIN_NAME="owdttg"
INSTALL_DIR="${OWDTTG_INSTALL_DIR:-$HOME/.local/bin}"

# Platform detection
os_raw=$(uname -s 2>/dev/null || echo unknown)
arch_raw=$(uname -m 2>/dev/null || echo unknown)

case "$os_raw" in
  Darwin) os=darwin ;;
  Linux)  os=linux ;;
  *)
    echo "owdttg: unsupported OS '$os_raw' — see https://github.com/$REPO/releases" >&2
    exit 1
    ;;
esac

case "$arch_raw" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64)  arch=x64 ;;
  *)
    echo "owdttg: unsupported architecture '$arch_raw' — see https://github.com/$REPO/releases" >&2
    exit 1
    ;;
esac

asset="$BIN_NAME-$os-$arch"
url="https://github.com/$REPO/releases/download/$TAG/$asset"

echo "owdttg $TAG"
echo "Downloading $url"

mkdir -p "$INSTALL_DIR"
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT INT TERM

if ! curl --proto '=https' --tlsv1.2 -LsSf "$url" -o "$tmp"; then
  echo "owdttg: download failed: $url" >&2
  exit 1
fi

install -m 0755 "$tmp" "$INSTALL_DIR/$BIN_NAME"

# macOS: strip the quarantine xattr that Safari/curl stamp on downloaded
# binaries. The binary is ad-hoc signed at build time, so once quarantine
# is gone Gatekeeper allows exec without a warning. Failure is non-fatal
# (e.g. when xattr is missing or the attr isn't set).
if [ "$os" = "darwin" ] && command -v xattr >/dev/null 2>&1; then
  xattr -d com.apple.quarantine "$INSTALL_DIR/$BIN_NAME" 2>/dev/null || true
fi

echo "Installed $BIN_NAME $TAG to $INSTALL_DIR/$BIN_NAME"

case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *)
    echo
    echo "Note: $INSTALL_DIR is not on your PATH."
    echo "      Add this to your shell rc (~/.zshrc, ~/.bashrc):"
    echo "        export PATH=\"$INSTALL_DIR:\$PATH\""
    ;;
esac
