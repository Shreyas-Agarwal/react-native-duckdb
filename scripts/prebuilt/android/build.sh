#!/usr/bin/env bash
# Compiles DuckDB and its extensions for one processor type, into <build folder>/pieces.
#
#   scripts/prebuilt/android/build.sh arm64-v8a /tmp/build
#
# Needs ANDROID_HOME, with CMake and the NDK that package/android/gradle.properties names. The
# other settings are those of package/android/build.gradle.
set -euo pipefail

if [ $# -ne 2 ]; then
  sed -n '2,7s/^# \{0,1\}//p' "$0" >&2
  exit 2
fi
abi="$1"
build="$2"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ndk="$(sed -n 's/^RNDuckDB_ndkVersion=//p' "$here/../../../package/android/gradle.properties")"
cmake="$ANDROID_HOME/cmake/${CMAKE_VERSION:-3.22.1}/bin"

"$cmake/cmake" -S "$here" -B "$build" -G Ninja \
  -DCMAKE_MAKE_PROGRAM="$cmake/ninja" \
  -DCMAKE_TOOLCHAIN_FILE="$ANDROID_HOME/ndk/$ndk/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-24 -DANDROID_STL=c++_shared \
  -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON -DCMAKE_BUILD_TYPE=Release
"$cmake/cmake" --build "$build" --target pieces
