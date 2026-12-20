#!/bin/bash
# Builds DeepFilterNet 3 for the web app: server/web/vendor/dfn/{df_bg.wasm,dfn-worklet.js}.
#   server/dfn/build.sh            # clones DeepFilterNet into a temp dir, builds in podman
# The model is built into df_bg.wasm (feature "default-model"); wasm.rs gets a tiny
# patch (dfn/wasm-default-model.patch) so df_create() with empty bytes uses it.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../web/vendor/dfn"
work=${WORK:-$(mktemp -d)}
[ -d "$work/src" ] || git clone -q --depth 1 https://github.com/Rikorose/DeepFilterNet.git "$work/src"
(cd "$work/src" && git apply --check "$here/wasm-default-model.patch" 2>/dev/null && git apply "$here/wasm-default-model.patch" || true)
podman run --rm -v "$work/src":/src:Z -v dfn-cargo:/usr/local/cargo/registry -w /src/libDF docker.io/library/rust:1 bash -c \
  'rustup target add wasm32-unknown-unknown >/dev/null && cargo install wasm-pack --locked -q &&
   RUSTFLAGS="-C target-feature=+simd128" wasm-pack build --release --target no-modules --out-dir /src/pkg -- --no-default-features --features wasm'
podman unshare chown -R 0:0 "$work/src" 2>/dev/null || true
mkdir -p "$out"
cp "$work/src/pkg/df_bg.wasm" "$out/df_bg.wasm"
cat "$here/polyfill.js" "$work/src/pkg/df.js" "$here/processor.js" > "$out/dfn-worklet.js"
cp "$work/src/LICENSE-APACHE" "$out/LICENSE-APACHE"; cp "$work/src/LICENSE-MIT" "$out/LICENSE-MIT"
echo "pronto: $out"
