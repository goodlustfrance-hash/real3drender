#!/usr/bin/env bash
# User-local engine only: no sudo, no system packages installed, no .env access.
set -euo pipefail
version=4.5.15
engine_root="${HOME}/.local/opt"
archive_name="blender-${version}-linux-x64.tar.xz"
expected=0d2b8bb2efe97e6c8eb57de6b7322f8800e1984e3125b60decca5f6771e4773e
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$engine_root/blender-runtime"
curl --fail --location "https://download.blender.org/release/Blender4.5/$archive_name" -o "$work/$archive_name"
actual=$(sha256sum "$work/$archive_name" | cut -d' ' -f1)
[ "$actual" = "$expected" ] || { echo 'Blender checksum mismatch' >&2; exit 1; }
tar -xf "$work/$archive_name" -C "$engine_root"
# Ubuntu 24.04 runtime libraries are unpacked locally, never installed globally.
(cd "$work" && apt-get download libsm6 libice6 libxrender1 libxi6 libxfixes3 libgl1 libglx0 libglvnd0)
for package in "$work"/*.deb; do dpkg-deb -x "$package" "$engine_root/blender-runtime"; done
LD_LIBRARY_PATH="$engine_root/blender-runtime/usr/lib/x86_64-linux-gnu" "$engine_root/blender-$version-linux-x64/blender" --version
