#!/bin/bash
set -euo pipefail

# Build DuckDB static libraries for iOS (device + simulator)
# and create a combined xcframework.
# Called from RNDuckDB.podspec prepare_command.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DUCKDB_DIR="${PACKAGE_DIR}/vendor/duckdb"
# Next to DuckDB's source, because fetch-duckdb.js replaces that folder for a new version.
BUILD_DIR="${PACKAGE_DIR}/vendor/duckdb-build-ios"
EXT_CONFIG="${BUILD_DIR}/duckdb-extensions.cmake"
DUCKDB_PIN="${SCRIPT_DIR}/duckdb-source.json"
JOBS="$(sysctl -n hw.ncpu)"
MIN_IOS="${1:-15.1}"
# Set to "iphonesimulator" or "iphoneos" to build only one. Both are needed for an app release.
read -r -a PLATFORMS <<< "${DUCKDB_IOS_PLATFORMS:-iphoneos iphonesimulator}"

# Run a command quietly, but show the end of its output if it fails.
run_logged() {
  local log status=0
  log="$(mktemp)"
  "$@" > "$log" 2>&1 || status=$?
  if [ "$status" -eq 0 ]; then
    tail -3 "$log"
  else
    echo "ERROR: '$1' failed (exit ${status}). Last 200 lines:" >&2
    tail -200 "$log" >&2
  fi
  rm -f "$log"
  return "$status"
}

echo "=== react-native-duckdb: Building DuckDB for iOS (min=${MIN_IOS}, jobs=${JOBS}) ==="

# Step 1: Get DuckDB's source and configure extensions
node "${SCRIPT_DIR}/fetch-duckdb.js"
echo "--- Configuring extensions ---"

# Try to read extensions from Podfile.properties.json (Expo managed workflow). The app is two
# folders above node_modules/<name>, or three above node_modules/@<scope>/<name>.
EXTENSIONS_FROM_PROPS=""
for CANDIDATE in "${PACKAGE_DIR}/../../ios/Podfile.properties.json" "${PACKAGE_DIR}/../../../ios/Podfile.properties.json"; do
  if [ -f "$CANDIDATE" ]; then
    EXTENSIONS_FROM_PROPS=$(node -e "
      const p = JSON.parse(require('fs').readFileSync('$CANDIDATE', 'utf8'));
      if (p['react-native-duckdb.extensions']) process.stdout.write(p['react-native-duckdb.extensions']);
    " 2>/dev/null || true)
    break
  fi
done

if [ -n "$EXTENSIONS_FROM_PROPS" ]; then
  node "${SCRIPT_DIR}/configure-extensions.js" --output "${EXT_CONFIG}" --extensions "${EXTENSIONS_FROM_PROPS}"
else
  node "${SCRIPT_DIR}/configure-extensions.js" --output "${EXT_CONFIG}"
fi

# Check if httpfs is in the generated extension config (needs OpenSSL + libcurl)
NEEDS_HTTPFS=false
if [ -f "$EXT_CONFIG" ] && grep -q "httpfs" "$EXT_CONFIG"; then
  NEEDS_HTTPFS=true
  echo "--- httpfs detected: will build OpenSSL + libcurl for each target ---"
fi

# Invalidate cached builds if the extensions or the DuckDB version changed
EXT_CONFIG_HASH=$(cat "${EXT_CONFIG}" "${DUCKDB_PIN}" | shasum -a 256 | cut -d' ' -f1)
for BUILD_SUBDIR in "iphoneos-arm64" "iphonesimulator-arm64"; do
  CACHED_HASH_FILE="${BUILD_DIR}/${BUILD_SUBDIR}/.extension_config_hash"
  if [ -d "${BUILD_DIR}/${BUILD_SUBDIR}" ]; then
    if [ ! -f "$CACHED_HASH_FILE" ] || [ "$(cat "$CACHED_HASH_FILE")" != "$EXT_CONFIG_HASH" ]; then
      echo "--- Extensions or DuckDB version changed, cleaning ${BUILD_SUBDIR} ---"
      rm -rf "${BUILD_DIR}/${BUILD_SUBDIR}"
    fi
  fi
done

# Shared cmake flags. DuckDB reads its version from Git, which the downloaded source does not have.
# The capabilities are the same as in android/CMakeLists.txt.
CMAKE_COMMON=(
  -DDUCKDB_EXPLICIT_VERSION="$(node -p "require('${DUCKDB_PIN}').version")"
  -DGIT_COMMIT_HASH="$(node -p "require('${DUCKDB_PIN}').commit")"
  -DDUCKDB_EXTENSION_CONFIGS="${EXT_CONFIG}"
  "-DDUCKDB_CAPABILITIES=httplib loadable_extensions"
  -DBUILD_SHELL=OFF
  -DBUILD_UNITTESTS=OFF
  -DBUILD_BENCHMARKS=OFF
  -DENABLE_SANITIZER=OFF
  -DENABLE_UBSAN=OFF
  -DEXTENSION_STATIC_BUILD=OFF
  -DBUILD_EXTENSIONS_ONLY=OFF
  -DCMAKE_BUILD_TYPE=Release
  -DCMAKE_CXX_STANDARD=20
  -DBUILD_SHARED_LIBS=OFF
)

build_arch() {
  local PLATFORM="$1"   # iphoneos | iphonesimulator
  local ARCH="$2"       # arm64 | x86_64
  local BUILD_SUBDIR="${PLATFORM}-${ARCH}"
  local FULL_BUILD_DIR="${BUILD_DIR}/${BUILD_SUBDIR}"

  echo "--- Building DuckDB for ${PLATFORM} (${ARCH}) ---"

  # Map platform+arch to vendor directory name for OpenSSL/curl
  local MAPPED_ARCH=""
  if [ "$PLATFORM" = "iphoneos" ]; then
    MAPPED_ARCH="${ARCH}"
  elif [ "$PLATFORM" = "iphonesimulator" ]; then
    MAPPED_ARCH="simulator-${ARCH}"
  fi

  # Build OpenSSL + libcurl if httpfs is enabled
  local HTTPFS_CMAKE_FLAGS=()
  if [ "$NEEDS_HTTPFS" = true ]; then
    echo "   Building OpenSSL + libcurl for ios-${MAPPED_ARCH}..."
    "${SCRIPT_DIR}/build-openssl-curl.sh" ios "${MAPPED_ARCH}"
    HTTPFS_CMAKE_FLAGS=(
      -DOPENSSL_ROOT_DIR="${PACKAGE_DIR}/vendor/openssl/ios-${MAPPED_ARCH}"
      -DOPENSSL_INCLUDE_DIR="${PACKAGE_DIR}/vendor/openssl/ios-${MAPPED_ARCH}/include"
      -DOPENSSL_SSL_LIBRARY="${PACKAGE_DIR}/vendor/openssl/ios-${MAPPED_ARCH}/lib/libssl.a"
      -DOPENSSL_CRYPTO_LIBRARY="${PACKAGE_DIR}/vendor/openssl/ios-${MAPPED_ARCH}/lib/libcrypto.a"
      -DOPENSSL_USE_STATIC_LIBS=TRUE
      -DCURL_ROOT="${PACKAGE_DIR}/vendor/curl/ios-${MAPPED_ARCH}"
      -DCURL_INCLUDE_DIR="${PACKAGE_DIR}/vendor/curl/ios-${MAPPED_ARCH}/include"
      -DCURL_LIBRARY="${PACKAGE_DIR}/vendor/curl/ios-${MAPPED_ARCH}/lib/libcurl.a"
    )
  fi

  local TARGET_TRIPLE="${ARCH}-apple-ios${MIN_IOS}"
  if [ "$PLATFORM" = "iphonesimulator" ]; then
    TARGET_TRIPLE="${TARGET_TRIPLE}-simulator"
  fi

  local SDK_PATH
  SDK_PATH="$(xcrun --sdk "${PLATFORM}" --show-sdk-path)"

  run_logged cmake -S "${DUCKDB_DIR}" -B "${FULL_BUILD_DIR}" -G "Unix Makefiles" \
    "${CMAKE_COMMON[@]}" \
    ${HTTPFS_CMAKE_FLAGS[@]+"${HTTPFS_CMAKE_FLAGS[@]}"} \
    -DCMAKE_SYSTEM_NAME=iOS \
    -DCMAKE_OSX_SYSROOT="${SDK_PATH}" \
    -DCMAKE_OSX_ARCHITECTURES="${ARCH}" \
    -DCMAKE_OSX_DEPLOYMENT_TARGET="${MIN_IOS}" \
    -DDUCKDB_EXPLICIT_PLATFORM="ios_${ARCH}"

  # Only what we link. Without targets, CMake also builds DuckDB's shared library.
  local TARGETS=(duckdb_static duckdb_httplib duckdb_loadable_extensions)
  local EXT
  for EXT in $(sed -n 's/^duckdb_extension_statically_link(\(.*\))$/\1/p' "${EXT_CONFIG}"); do
    TARGETS+=("${EXT}_extension")
  done
  run_logged cmake --build "${FULL_BUILD_DIR}" --config Release -j"${JOBS}" --target "${TARGETS[@]}"

  # Combine all .a files into one per architecture
  local COMBINED="${FULL_BUILD_DIR}/libduckdb_combined.a"
  local ALL_LIBS=()

  # Find all .a files produced by the build, except the combined one from an earlier run
  while IFS= read -r -d '' lib; do
    ALL_LIBS+=("${lib}")
  done < <(find "${FULL_BUILD_DIR}" -name "*.a" ! -name "$(basename "${COMBINED}")" -print0)

  # The function that registers the extensions, which Database.cpp calls. DuckDB's build generates it
  # for its own shared library, with the same extensions as ours.
  local LOADER="${FULL_BUILD_DIR}/duckdb_static_extension_loader"
  run_logged xcrun --sdk "${PLATFORM}" clang -c "${FULL_BUILD_DIR}/src/duckdb_static_extension_loader.c" \
    -o "${LOADER}.o" -target "${TARGET_TRIPLE}" -isysroot "${SDK_PATH}" -I "${DUCKDB_DIR}/src/include"
  ALL_LIBS+=("${LOADER}.o")

  # Include vendor OpenSSL + libcurl static libs when httpfs is enabled
  if [ "$NEEDS_HTTPFS" = true ]; then
    local VENDOR_SSL="${PACKAGE_DIR}/vendor/openssl/ios-${MAPPED_ARCH}/lib"
    local VENDOR_CURL="${PACKAGE_DIR}/vendor/curl/ios-${MAPPED_ARCH}/lib"
    for vendor_lib in "${VENDOR_SSL}/libssl.a" "${VENDOR_SSL}/libcrypto.a" "${VENDOR_CURL}/libcurl.a"; do
      if [ -f "$vendor_lib" ]; then
        ALL_LIBS+=("${vendor_lib}")
      else
        echo "WARNING: Expected vendor lib not found: ${vendor_lib}"
      fi
    done
  fi

  if [ ${#ALL_LIBS[@]} -eq 0 ]; then
    echo "ERROR: No .a files found in ${FULL_BUILD_DIR}"
    exit 1
  fi

  echo "   Combining ${#ALL_LIBS[@]} static libraries..."
  libtool -static -o "${COMBINED}" "${ALL_LIBS[@]}" 2>/dev/null
  echo "   Combined: ${COMBINED} ($(du -h "${COMBINED}" | cut -f1))"

  # Save extension config hash for cache invalidation
  echo "$EXT_CONFIG_HASH" > "${FULL_BUILD_DIR}/.extension_config_hash"
}

# Step 2: Build for each platform
XCFRAMEWORK_ARGS=()
for PLATFORM in "${PLATFORMS[@]}"; do
  build_arch "$PLATFORM" "arm64"
  XCFRAMEWORK_ARGS+=(
    -library "${BUILD_DIR}/${PLATFORM}-arm64/libduckdb_combined.a"
    -headers "${DUCKDB_DIR}/src/include"
  )
done

# Step 3: Create xcframework
echo "--- Creating DuckDB.xcframework ---"
rm -rf "${BUILD_DIR}/DuckDB.xcframework"
mkdir -p "${BUILD_DIR}"

run_logged xcodebuild -create-xcframework \
  "${XCFRAMEWORK_ARGS[@]}" \
  -output "${BUILD_DIR}/DuckDB.xcframework"

# Step 4: Copy xcframework into package/ so CocoaPods can find it
# vendored_frameworks paths must be within the pod source tree
rm -rf "${PACKAGE_DIR}/DuckDB.xcframework"
cp -R "${BUILD_DIR}/DuckDB.xcframework" "${PACKAGE_DIR}/DuckDB.xcframework"

# Step 5: Write extension metadata for podspec to read
EXT_META="${PACKAGE_DIR}/.duckdb-extensions.json"
if [ "$NEEDS_HTTPFS" = true ]; then
  echo '{"httpfs":true}' > "$EXT_META"
else
  echo '{}' > "$EXT_META"
fi

echo "=== DuckDB.xcframework created at ${PACKAGE_DIR}/DuckDB.xcframework ==="
