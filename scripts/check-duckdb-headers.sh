#!/usr/bin/env bash
# Keeps our code on DuckDB's stable C API (docs/decisions/0007-c-api-port.md):
# - Only package/cpp/profiling.cpp may include DuckDB's C++ headers.
# - Only package/cpp/capi/Streaming.cpp may use functions that DuckDB has deprecated.
set -euo pipefail
cd "$(dirname "$0")/.."

files=$(git ls-files --cached --others --exclude-standard -- \
  'package/cpp/*' 'package/ios/*' 'package/android/*.cpp' 'package/android/*.hpp' 'package/android/*.h')
failed=0

# check <the only file that may> <pattern> <message>
check() {
  local found
  # grep also fails if it finds nothing, so look at what it printed instead.
  found=$(grep -v -x -F "$1" <<< "$files" | tr '\n' '\0' | xargs -0 grep -nHE "$2" -- || true)
  [ -n "$found" ] || return 0
  echo "$3"
  echo "$found"
  failed=1
}

check package/cpp/profiling.cpp \
  '^[[:space:]]*#[[:space:]]*(include|import)[[:space:]]*["<]([^">]*/)?duckdb(\.hpp|/)' \
  "Only package/cpp/profiling.cpp may include DuckDB's C++ headers. Use duckdb.h instead:"
check package/cpp/capi/Streaming.cpp \
  '^[[:space:]]*#[[:space:]]*undef[[:space:]]+DUCKDB_API_NO_DEPRECATED' \
  "Only package/cpp/capi/Streaming.cpp may use DuckDB's deprecated functions:"

exit "$failed"
