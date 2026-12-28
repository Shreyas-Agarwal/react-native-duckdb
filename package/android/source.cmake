# Compiles DuckDB and its extensions from source. Included by our library, for apps that choose
# this, and by scripts/prebuilt/android, which makes the libraries that all other apps download.
#
# Needs NODE_EXECUTABLE and APP_ROOT_DIR, the folder of the app whose package.json has the list of
# extensions, or the list itself in DUCKDB_EXTENSIONS.

# Get DuckDB's source. A change of the version has to run this file again.
set(DUCKDB_SOURCE_DIR "${CMAKE_CURRENT_LIST_DIR}/../vendor/duckdb")
set(DUCKDB_INCLUDE_DIR "${DUCKDB_SOURCE_DIR}/src/include")
set(DUCKDB_SOURCE_PIN "${CMAKE_CURRENT_LIST_DIR}/../scripts/duckdb-source.json")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  ${DUCKDB_SOURCE_PIN}
  ${CMAKE_CURRENT_LIST_DIR}/../scripts/configure-extensions.js
)
execute_process(
  COMMAND ${NODE_EXECUTABLE} ${CMAKE_CURRENT_LIST_DIR}/../scripts/fetch-duckdb.js
  RESULT_VARIABLE FETCH_RESULT
)
if(NOT FETCH_RESULT EQUAL 0)
  message(FATAL_ERROR "zugvogel: Could not get DuckDB's source (exit ${FETCH_RESULT})")
endif()

# DuckDB reads its version from Git, which the downloaded source does not have.
file(READ ${DUCKDB_SOURCE_PIN} _duckdb_pin)
string(JSON _duckdb_version GET "${_duckdb_pin}" version)
string(JSON _duckdb_commit GET "${_duckdb_pin}" commit)
set(DUCKDB_EXPLICIT_VERSION "${_duckdb_version}" CACHE STRING "" FORCE)
set(GIT_COMMIT_HASH "${_duckdb_commit}")

# Generate the list of extensions for DuckDB's build.
# APP_ROOT_DIR is passed from build.gradle (rootProject.projectDir.parentFile).
# DUCKDB_EXTENSIONS is set from gradle.properties when Expo config plugin is used.
set(EXT_CONFIG_PATH "${CMAKE_BINARY_DIR}/duckdb-extensions.cmake")
set(CONFIGURE_ARGS
  ${NODE_EXECUTABLE} ${CMAKE_CURRENT_LIST_DIR}/../scripts/configure-extensions.js
  --output ${EXT_CONFIG_PATH}
  --app-root ${APP_ROOT_DIR}
)

# When extensions are provided via gradle.properties (Expo managed workflow),
# pass them directly — this overrides package.json discovery.
if(NOT "${DUCKDB_EXTENSIONS}" STREQUAL "")
  list(APPEND CONFIGURE_ARGS --extensions "${DUCKDB_EXTENSIONS}")
endif()

execute_process(
  COMMAND ${CONFIGURE_ARGS}
  RESULT_VARIABLE CONFIGURE_RESULT
)
if(NOT CONFIGURE_RESULT EQUAL 0)
  message(FATAL_ERROR "zugvogel: Extension configuration failed (exit ${CONFIGURE_RESULT})")
endif()

# DuckDB build options — disable everything we don't need on mobile
set(DUCKDB_EXTENSION_CONFIGS "${EXT_CONFIG_PATH}" CACHE STRING "" FORCE)
# Everything except local_extension_repository, which looks for extensions in the folders of the
# computer that built the app.
set(DUCKDB_CAPABILITIES "httplib loadable_extensions" CACHE STRING "" FORCE)
set(BUILD_SHELL OFF CACHE BOOL "" FORCE)
set(BUILD_UNITTESTS OFF CACHE BOOL "" FORCE)
set(BUILD_BENCHMARKS OFF CACHE BOOL "" FORCE)
set(ENABLE_SANITIZER OFF CACHE BOOL "" FORCE)
set(ENABLE_UBSAN OFF CACHE BOOL "" FORCE)
set(EXTENSION_STATIC_BUILD OFF CACHE BOOL "" FORCE)
set(BUILD_EXTENSIONS_ONLY OFF CACHE BOOL "" FORCE)
set(DUCKDB_EXPLICIT_PLATFORM "android_${ANDROID_ABI}" CACHE STRING "" FORCE)

# Check if httpfs is in the extension config (needs OpenSSL + libcurl)
if(EXISTS "${EXT_CONFIG_PATH}")
  file(READ "${EXT_CONFIG_PATH}" _ext_config_content)
  if(_ext_config_content MATCHES "httpfs")
    # httpfs requires OpenSSL + libcurl.
    message(STATUS "zugvogel: httpfs detected, building OpenSSL + libcurl for ${ANDROID_ABI}")

    # Pass NDK path from build.gradle so the cross-compilation script can find the toolchain
    if(ANDROID_NDK_FOR_HTTPFS)
      set(ENV{ANDROID_NDK_ROOT} "${ANDROID_NDK_FOR_HTTPFS}")
    endif()

    # The CMake in the Android SDK is usually not on the PATH.
    set(ENV{CMAKE} "${CMAKE_COMMAND}")

    set(VENDOR_DIR "${CMAKE_CURRENT_LIST_DIR}/../vendor")
    execute_process(
      COMMAND bash "${CMAKE_CURRENT_LIST_DIR}/../scripts/build-openssl-curl.sh" android "${ANDROID_ABI}"
      RESULT_VARIABLE _httpfs_deps_result
    )
    if(NOT _httpfs_deps_result EQUAL 0)
      message(FATAL_ERROR "zugvogel: Failed to build OpenSSL/curl for httpfs (${ANDROID_ABI})")
    endif()

    # CMake's FindOpenSSL and FindCURL modules don't reliably locate libs during
    # NDK cross-compilation (sysroot search paths don't include our vendor dir).
    # Spell out every path so DuckDB's httpfs extension links correctly.
    set(OPENSSL_ROOT_DIR "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}" CACHE PATH "" FORCE)
    set(OPENSSL_INCLUDE_DIR "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}/include" CACHE PATH "" FORCE)
    set(OPENSSL_SSL_LIBRARY "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}/lib/libssl.a" CACHE FILEPATH "" FORCE)
    set(OPENSSL_CRYPTO_LIBRARY "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}/lib/libcrypto.a" CACHE FILEPATH "" FORCE)
    set(OPENSSL_USE_STATIC_LIBS TRUE CACHE BOOL "" FORCE)
    set(CURL_ROOT "${VENDOR_DIR}/curl/android-${ANDROID_ABI}" CACHE PATH "" FORCE)
    set(CURL_INCLUDE_DIR "${VENDOR_DIR}/curl/android-${ANDROID_ABI}/include" CACHE PATH "" FORCE)
    set(CURL_LIBRARY "${VENDOR_DIR}/curl/android-${ANDROID_ABI}/lib/libcurl.a" CACHE FILEPATH "" FORCE)
    set(_HTTPFS_ENABLED TRUE)
  endif()
endif()

# Check if VSS extension is in the config — needs aligned_alloc workaround on Android.
# Android Bionic's aligned_alloc requires API level 28+, but we target API 24.
# The usearch library (bundled in duckdb-vss) calls aligned_alloc directly.
# We provide an inline wrapper using posix_memalign (available since API 16).
if(EXISTS "${EXT_CONFIG_PATH}")
  file(READ "${EXT_CONFIG_PATH}" _ext_config_content_vss)
  if(_ext_config_content_vss MATCHES "vss")
    message(STATUS "zugvogel: VSS detected, adding aligned_alloc workaround for Android API ${ANDROID_NATIVE_API_LEVEL}")
    set(_VSS_ENABLED TRUE)
  endif()
endif()

# Always build DuckDB with Release optimizations (-O3 -DNDEBUG), even for debug
# app builds. This matches the iOS behavior where DuckDB.xcframework is always
# pre-built with -DCMAKE_BUILD_TYPE=Release. Without this, AGP maps debug builds
# to CMAKE_BUILD_TYPE=Debug which compiles DuckDB at -O0 — causing ~30x slowdowns.
#
# We use a wrapper subdirectory to scope add_compile_options to DuckDB only.
# The wrapper's add_compile_options(-O3 -DNDEBUG) applies to DuckDB and its
# children but NOT to our RNDuckDB target.
add_subdirectory(${CMAKE_CURRENT_LIST_DIR}/duckdb-release-wrapper ${CMAKE_CURRENT_BINARY_DIR}/duckdb EXCLUDE_FROM_ALL)

# What DuckDB made, for duckdb_link_extensions().
get_directory_property(_duckdb_capabilities DIRECTORY ${DUCKDB_SOURCE_DIR}
  DEFINITION DUCKDB_STATICALLY_LINKED_CAPABILITIES)
get_directory_property(_duckdb_extensions DIRECTORY ${DUCKDB_SOURCE_DIR}
  DEFINITION DUCKDB_STATICALLY_LINKED_EXTENSIONS)
set(DUCKDB_MODULE_BASE_DIR ${DUCKDB_SOURCE_DIR})
