#!/usr/bin/env bash
# Prove a Tideforge GLB loads in Isla Calavera's C++20 GltfLoader.
# Usage: tests/integration/verify-in-isla-loader.sh [path/to/model.glb]
# Env:   ISLA_ROOT  Isla C++ engine root (contains engine/assets/GltfLoader.hpp)
#        CXX        compiler (default: g++)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ISLA_ROOT="${ISLA_ROOT:-$HOME/Development/isla-calavera/isla_calavera}"
CXX="${CXX:-g++}"
GLB="${1:-$ROOT/out/sloop_hull/sloop_hull.glb}"
MANIFEST="$(dirname "$GLB")/manifest.json"
BUILD_DIR="${TMPDIR:-/tmp}/tideforge-harness"
mkdir -p "$BUILD_DIR"

if [[ ! -f "$ISLA_ROOT/engine/assets/GltfLoader.hpp" ]]; then
  echo "BLOCKED: Isla GltfLoader not found under ISLA_ROOT=$ISLA_ROOT" >&2
  exit 3
fi
if [[ ! -f "$GLB" ]]; then
  echo "BLOCKED: GLB not found: $GLB (run: node src/cli.ts build recipes/sloop_hull.ts)" >&2
  exit 3
fi

"$CXX" -std=c++20 -O1 -Wall -Wextra \
  -I "$ISLA_ROOT" \
  "$ROOT/tests/cpp/gltf_loader_harness.cpp" \
  "$ISLA_ROOT/engine/assets/GltfLoader.cpp" \
  -o "$BUILD_DIR/gltf_loader_harness"

if [[ -f "$MANIFEST" ]] && command -v node >/dev/null 2>&1; then
  read -r WANT_V WANT_T WANT_P < <(node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    console.log(m.stats.vertices, m.stats.triangles, m.stats.parts);
  ' "$MANIFEST")
  "$BUILD_DIR/gltf_loader_harness" "$GLB" "$WANT_V" "$WANT_T" "$WANT_P"
else
  "$BUILD_DIR/gltf_loader_harness" "$GLB"
fi
