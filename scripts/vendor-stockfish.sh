#!/usr/bin/env bash
# Vendors the Stockfish engine that analyze_position runs into engine/.
#
# Source: the GitHub release assets of nmrugg/stockfish.js (GPL-3.0), pinned by
# tag and sha256. The files are shipped unmodified; src/engine/uci-engine.ts
# starts the build's Node entry point as a child process and talks UCI to it.
# The output is committed so the repository and the npm package match.
#
# Upgrading: change TAG and the sha256 values (the GitHub release page and
# `gh release view <tag> -R nmrugg/stockfish.js --json assets` show them),
# update the file names in src/engine/uci-engine.ts and engine/README.txt, and
# fork/sync the new tag to our mirror (GPL-3.0 section 6(d) source offer).
#
# Usage: scripts/vendor-stockfish.sh
set -euo pipefail

TAG="v19.0.2"
REPO="nmrugg/stockfish.js"

# name|sha256
ASSETS=(
  "stockfish-19-lite-single.js|2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c"
  "stockfish-19-lite-single.wasm|ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de"
)
# The licence text from the repository at the same tag.
COPYING_SHA256="0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${ROOT}/engine"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

fetch_checked() {
  local url="$1" dest="$2" expected="$3"
  echo "Downloading ${url}"
  curl --fail --location --silent --show-error --retry 3 -o "${dest}" "${url}"
  local actual
  actual="$(sha256_of "${dest}")"
  if [[ "${actual}" != "${expected}" ]]; then
    echo "sha256 mismatch for ${url}" >&2
    echo "  expected ${expected}" >&2
    echo "  actual   ${actual}" >&2
    exit 1
  fi
}

for entry in "${ASSETS[@]}"; do
  name="${entry%%|*}"
  sum="${entry##*|}"
  fetch_checked "https://github.com/${REPO}/releases/download/${TAG}/${name}" "${TMP}/${name}" "${sum}"
done
fetch_checked "https://raw.githubusercontent.com/${REPO}/${TAG}/Copying.txt" "${TMP}/COPYING.txt" "${COPYING_SHA256}"

mkdir -p "${OUT}"
cp "${TMP}"/stockfish-19-lite-single.js "${TMP}"/stockfish-19-lite-single.wasm "${TMP}/COPYING.txt" "${OUT}/"
echo "Wrote ${OUT}:"
ls -l "${OUT}"
