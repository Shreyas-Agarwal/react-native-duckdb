#!/usr/bin/env bash
# DuckDB takes its version from a Git tag, and builds as v0.0.1 without one. A shallow
# submodule has no tags, so this adds the tag of the checked-out commit.
set -euo pipefail

duckdb="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/duckdb"
if ! git -C "$duckdb" describe --tags --exact-match 2> /dev/null; then
  commit=$(git -C "$duckdb" rev-parse HEAD)
  tag=$(git -C "$duckdb" ls-remote --tags origin | awk -v c="$commit" '$1 == c {t = $2} END {sub(/\^\{\}$/, "", t); print t}')
  if [ -z "$tag" ]; then
    echo "DuckDB commit $commit is not a tagged release" >&2
    exit 1
  fi
  git -C "$duckdb" tag "${tag#refs/tags/}" "$commit"
  git -C "$duckdb" describe --tags
fi
