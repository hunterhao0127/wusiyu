#!/bin/bash
set -euo pipefail
if [[ $# -gt 0 ]]; then
  sparkle_dir=$(cd "$1" && pwd)
fi
cd "$(dirname "$0")"

sparkle_version=2.11.0
sparkle_sha256=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e
stage="$PWD/.sparkle"
tmp=$(mktemp -d "$PWD/.sparkle-XXXXXX")
trap 'rm -rf "$tmp"' EXIT

if [[ $# -gt 0 ]]; then
  ditto "$sparkle_dir/Sparkle.framework" "$tmp/Sparkle.framework"
else
  archive="Sparkle-$sparkle_version.tar.xz"
  curl --fail --location --silent --show-error --output "$tmp/$archive" \
    "https://github.com/sparkle-project/Sparkle/releases/download/$sparkle_version/$archive"
  printf '%s  %s\n' "$sparkle_sha256" "$tmp/$archive" | shasum -a 256 -c -
  tar -xJf "$tmp/$archive" -C "$tmp" ./Sparkle.framework
fi

codesign --verify --deep --strict "$tmp/Sparkle.framework"
node_version=$(node -p 'process.versions.node')
node_headers="${NODE_HEADERS_DIR:-$HOME/Library/Caches/node-gyp/$node_version/include/node}"
if [[ ! -f "$node_headers/node_api.h" ]]; then
  npx --yes node-gyp install "$node_version"
fi

xcrun clang++ -arch arm64 -std=c++17 -bundle -undefined dynamic_lookup -fobjc-arc \
  -I "$node_headers" -F "$tmp" -framework Cocoa -framework Sparkle \
  -Wl,-rpath,@executable_path/../Frameworks sparkle.mm -o "$tmp/sparkle.node"

mkdir -p "$stage"
rm -rf "$stage/Sparkle.framework"
mv "$tmp/Sparkle.framework" "$tmp/sparkle.node" "$stage/"
